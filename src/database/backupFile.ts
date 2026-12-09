import { JSONParser, TokenType } from '@streamparser/json';
import Dexie from 'dexie';

import { validateBackupRelations } from './backup';
import { db, timestamp } from './db';
import { isLegacyTemplate } from './defaults';
import {
  backupSchema, categorySchema, countdownSchema, daySchema, deferralSchema, quickNoteSchema, recordSchema, taskSchema,
  templateSchema, type Backup,
} from './schema';

const headerSchema = backupSchema.pick({ app: true, version: true, exportedAt: true, settings: true });
const rowSchemas = {
  categories: categorySchema, tasks: taskSchema, records: recordSchema, days: daySchema, deferrals: deferralSchema,
  templates: templateSchema, quickNotes: quickNoteSchema, countdowns: countdownSchema,
};
type Collection = keyof typeof rowSchemas;
const collections = Object.keys(rowSchemas) as Collection[];
const optionalCollections: Collection[] = ['quickNotes', 'countdowns'];
const pageSize = 256;
const chunkBytes = 256 * 1024;

type Row<C extends Collection> = NonNullable<Backup[C]>[number];
type Relations = Required<Parameters<typeof validateBackupRelations>[0]>;
type RelationRow = { [C in Collection]: Relations[C][number] };
const project: { [C in Collection]: (row: Row<C>) => RelationRow[C] } = {
  categories: ({ id }) => ({ id }),
  tasks: ({ id, categoryId }) => ({ id, categoryId }),
  records: ({ id, taskId, date, topOrder, status }) => ({ id, taskId, date, topOrder, status }),
  days: ({ id }) => ({ id }),
  deferrals: ({ id, fromRecordId, toRecordId }) => ({ id, fromRecordId, toRecordId }),
  templates: ({ id, categoryId }) => ({ id, categoryId }),
  quickNotes: ({ id }) => ({ id }),
  countdowns: ({ id }) => ({ id }),
};

function invalidBackup(): never {
  throw new Error('INVALID_BACKUP');
}

export async function exportBackupFile() {
  return db.transaction('r', db.tables, async () => {
    const header = headerSchema.parse({
      app: 'personal-growth', version: 1, exportedAt: timestamp(), settings: await db.settings.get('preferences'),
    });
    const parts: BlobPart[] = [JSON.stringify(header).slice(0, -1)];
    for (const name of collections) {
      parts.push(`,"${name}":[`);
      const table = db.table<{ id: string }, string>(name);
      let page = await table.orderBy(':id').limit(pageSize).toArray();
      while (page.length) {
        const json = page.map((row) => JSON.stringify(rowSchemas[name].parse(row))).join(',');
        parts.push(new Blob([json]));
        if (page.length < pageSize) break;
        page = await table.where(':id').above(page[page.length - 1].id).limit(pageSize).toArray();
        if (page.length) parts.push(',');
      }
      parts.push(']');
    }
    return new Blob([...parts, '}'], { type: 'application/json' });
  });
}

type Preview = {
  file: Blob;
  counts: Partial<Record<Collection, number>>;
};
type Batch = Partial<Record<Collection, { id: string }[]>>;

async function scanBackup(file: Blob, write?: (batch: Batch) => Promise<void>) {
  const header: Record<string, unknown> = {};
  const present = new Set<Collection>();
  const relations: { [C in Collection]: RelationRow[C][] } = {
    categories: [], tasks: [], records: [], days: [], deferrals: [], templates: [], quickNotes: [], countdowns: [],
  };
  let batch: Batch = {};

  function acceptRow<C extends Collection>(name: C, value: unknown) {
    const row = rowSchemas[name].parse(value) as Row<C>;
    relations[name].push(project[name](row));
    if (write) {
      const rows: { id: string }[] = batch[name] ?? [];
      rows.push(row);
      batch[name] = rows;
    }
  }

  const parser = new JSONParser({
    paths: ['$.app', '$.version', '$.exportedAt', '$.settings', ...collections.map((name) => `$.${name}.*`)],
    keepStack: false,
  });
  let depth = 0;
  let previous: TokenType;
  let field: string | undefined;
  // Detect empty arrays without selecting entire arrays in the parser.
  parser.onToken = ({ token, value }) => {
    if (depth === 0 && token !== TokenType.LEFT_BRACE) invalidBackup();
    if (depth === 1 && token === TokenType.STRING && (previous === TokenType.COMMA || previous === TokenType.LEFT_BRACE)) {
      field = value as string;
    }
    if (depth === 1 && previous === TokenType.COLON && collections.includes(field as Collection)) {
      const name = field as Collection;
      if (token !== TokenType.LEFT_BRACKET || present.has(name)) invalidBackup();
      present.add(name);
    }
    if (token === TokenType.LEFT_BRACE || token === TokenType.LEFT_BRACKET) depth++;
    if (token === TokenType.RIGHT_BRACE || token === TokenType.RIGHT_BRACKET) depth--;
    previous = token;
  };
  parser.onValue = ({ value, key, stack }) => {
    if (stack.length === 1) {
      if (typeof key !== 'string' || Object.hasOwn(header, key)) invalidBackup();
      header[key] = value;
    } else {
      acceptRow(stack[1].key as Collection, value);
    }
  };

  for (let offset = 0; offset < file.size; offset += chunkBytes) {
    const data = file.slice(offset, offset + chunkBytes).arrayBuffer();
    // Keep the restore transaction alive only while reading this file chunk.
    const bytes = await (write ? Dexie.waitFor(data) : data);
    parser.write(new Uint8Array(bytes));
    if (write) {
      await write(batch);
      batch = {};
    }
  }
  if (!parser.isEnded) parser.end();
  if (collections.some((name) => !optionalCollections.includes(name) && !present.has(name))) invalidBackup();
  const { settings } = headerSchema.parse(header);
  validateBackupRelations(relations);
  const counts = Object.fromEntries(collections.filter((name) => present.has(name)).map((name) => [name, relations[name].length]));
  return { settings, counts };
}

export async function previewBackupFile(file: Blob): Promise<Preview> {
  const { counts } = await scanBackup(file);
  return { file, counts };
}

export async function restoreBackupFile({ file, counts }: Preview) {
  await db.transaction('rw', db.tables, async () => {
    const tables = db.tables.filter(({ name }) => !optionalCollections.includes(name as Collection) || Object.hasOwn(counts, name));
    await Promise.all(tables.map((table) => table.clear()));
    const restored = await scanBackup(file, async (batch) => {
      for (const name of collections) {
        const rows = name === 'templates'
          ? (batch.templates as Row<'templates'>[] | undefined)?.filter((row) => !isLegacyTemplate(row))
          : batch[name];
        if (rows?.length) await db.table(name).bulkAdd(rows);
      }
    });
    if (collections.some((name) => counts[name] !== restored.counts[name])) invalidBackup();
    await db.settings.add(restored.settings);
  });
}

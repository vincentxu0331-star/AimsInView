import type { Backup, TaskRecord } from './schema';

type RepeatData = Pick<Backup, 'tasks' | 'records' | 'deferrals'>;

// Follow each postponed occurrence to its replacement. A replacement that has
// since become its own repeat series keeps that series and its records.
export function pruneRepeats(data: RepeatData, seriesIds: ReadonlySet<string>, exceptions?: ReadonlyMap<string, TaskRecord>): RepeatData {
  if (!seriesIds.size && !exceptions?.size) return data;
  const taskById = new Map(data.tasks.map((task) => [task.id, task]));
  const recordById = new Map(data.records.map((record) => [record.id, record]));
  const recordByTask = new Map<string, TaskRecord[]>();
  for (const record of data.records) {
    const records = recordByTask.get(record.taskId);
    if (records) records.push(record);
    else recordByTask.set(record.taskId, [record]);
  }
  const linkBySource = new Map(data.deferrals.map((link) => [link.fromRecordId, link]));
  const deletedTasks = new Set(seriesIds);
  const deletedRecords = new Set<string>();
  const sources = new Set(exceptions?.keys());

  for (const taskId of deletedTasks) {
    for (const record of recordByTask.get(taskId) ?? []) {
      deletedRecords.add(record.id);
      sources.add(record.id);
    }
  }
  for (const id of sources) {
    const link = linkBySource.get(id);
    const target = link && recordById.get(link.toRecordId);
    if (!target || taskById.get(target.taskId)?.repeat.kind !== 'once' || deletedTasks.has(target.taskId)) continue;
    deletedTasks.add(target.taskId);
    for (const record of recordByTask.get(target.taskId) ?? []) {
      deletedRecords.add(record.id);
      sources.add(record.id);
    }
  }

  const unlinked = new Set<string>();
  const deferrals = data.deferrals.filter((link) => {
    if (sources.has(link.fromRecordId)) return false;
    if (!deletedRecords.has(link.toRecordId)) return true;
    unlinked.add(link.fromRecordId);
    return false;
  });
  return {
    tasks: data.tasks.filter((task) => !deletedTasks.has(task.id)),
    records: data.records.filter((record) => !deletedRecords.has(record.id)).map((record) =>
      exceptions?.get(record.id) ?? (unlinked.has(record.id)
        ? { ...record, status: 'removed', completedAt: undefined, topOrder: undefined } : record)),
    deferrals,
  };
}

export function repeatDateExceptions(data: RepeatData): TaskRecord[] {
  const removed = data.records.filter((record) => record.status === 'removed');
  if (!removed.length) return removed;
  const repeating = new Set(data.tasks.filter((task) => task.repeat.kind !== 'once').map((task) => task.id));
  const parents = new Map(data.deferrals.map((link) => [link.toRecordId, link.fromRecordId]));
  const records = new Map(data.records.map((record) => [record.id, record]));
  return removed.filter((record) => {
    let current: TaskRecord | undefined = record;
    while (current) {
      if (repeating.has(current.taskId)) return true;
      const parent = parents.get(current.id);
      current = parent ? records.get(parent) : undefined;
    }
    return false;
  });
}

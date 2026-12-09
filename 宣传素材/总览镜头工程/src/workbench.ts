import {
  POSTPONEMENT_BACKGROUND, POSTPONEMENT_DURATION, PortfolioPostponement,
  PostponementPicture, PostponementTitles, titleDefaults,
} from './PortfolioPostponement';

export const WORKBENCH = {
  name: 'AimsInView · 06 延期与历史补录',
  fps: 30,
  width: 1080,
  height: 1920,
  total: POSTPONEMENT_DURATION,
  background: POSTPONEMENT_BACKGROUND,
  shots: [{
    id: 'postponement-picture', label: '真实界面与运镜',
    from: 0, duration: POSTPONEMENT_DURATION, component: PostponementPicture,
  }],
  captions: [{
    id: 'postponement-titles', label: '镜头文案',
    from: 0, duration: POSTPONEMENT_DURATION, component: PostponementTitles,
    props: titleDefaults,
    schema: Object.entries(titleDefaults).map(([key, value], index) => ({
      type: 'text' as const, key, label: `第 ${index + 1} 段说明`, default: value,
    })),
  }],
  original: PortfolioPostponement,
};

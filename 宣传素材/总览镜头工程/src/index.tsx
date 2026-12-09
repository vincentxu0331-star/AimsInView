import React from 'react';
import { Composition, registerRoot } from 'remotion';
import { DURATION, HEIGHT, WIDTH, NeonFrameForerun } from './Overview';

import { PORTFOLIO_FILM_DURATION, PortfolioFilm } from './PortfolioFilm';
import { SCHEDULE_DURATION, PortfolioSchedule } from './PortfolioSchedule';
import { POSTPONEMENT_DURATION, PortfolioPostponement } from './PortfolioPostponement';
import { EXECUTION_DURATION, PortfolioExecution } from './PortfolioExecution';
import { ORGANIZE_DURATION, PortfolioOrganize } from './PortfolioOrganize';
import { TASK_DURATION, PortfolioTask } from './PortfolioTask';
import { OPENING_DURATION, PortfolioOpening } from './PortfolioOpening';
import { TABLET_DURATION, TabletExploded } from './TabletExploded';

function Root() {
  return <>
    <Composition id="Overview" component={NeonFrameForerun}
    durationInFrames={DURATION} fps={30} width={WIDTH} height={HEIGHT} />
    <Composition id="TabletExploded" component={TabletExploded}
      durationInFrames={TABLET_DURATION} fps={30} width={WIDTH} height={HEIGHT} />
    <Composition id="PortfolioOpening" component={PortfolioOpening}
      durationInFrames={OPENING_DURATION} fps={30} width={WIDTH} height={HEIGHT} />
    <Composition id="PortfolioTask" component={PortfolioTask}
      durationInFrames={TASK_DURATION} fps={30} width={WIDTH} height={HEIGHT} />
    <Composition id="PortfolioOrganize" component={PortfolioOrganize}
      durationInFrames={ORGANIZE_DURATION} fps={30} width={WIDTH} height={HEIGHT} />
    <Composition id="PortfolioExecution" component={PortfolioExecution}
      durationInFrames={EXECUTION_DURATION} fps={30} width={WIDTH} height={HEIGHT} />
    <Composition id="PortfolioSchedule" component={PortfolioSchedule}
      durationInFrames={SCHEDULE_DURATION} fps={30} width={WIDTH} height={HEIGHT} />
    <Composition id="PortfolioPostponement" component={PortfolioPostponement}
      durationInFrames={POSTPONEMENT_DURATION} fps={30} width={WIDTH} height={HEIGHT} />
    <Composition id="PortfolioFilm" component={PortfolioFilm}
      durationInFrames={PORTFOLIO_FILM_DURATION} fps={30} width={WIDTH} height={HEIGHT} />
  </>;
}

registerRoot(Root);

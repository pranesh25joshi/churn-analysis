import { Database, Layers, Trophy } from 'lucide-react';
import { useLab, navigateTo } from '../state';

export default function Topbar({ stage }) {
  const { meta, settings, winnerInfo, currentRuns } = useLab();
  const strategy = meta.strategies.find((s) => s.id === settings.strategy);
  const nRatios = settings.features.length;
  const winner = winnerInfo?.winner;
  const anyRun = Object.keys(currentRuns).length > 0;

  return (
    <header className="topbar">
      <div className="topbar-left">
        <div className="crumb">
          <span className="crumb-group">{stage.group}</span>
          <span className="crumb-sep">/</span>
          <span className="crumb-current">
            <span className="crumb-num">{stage.num}</span>
            {stage.title}
          </span>
        </div>
      </div>
      <div className="topbar-right">
        <button type="button" className="chip" onClick={() => navigateTo('trust')} title="Change the dataset strategy on the Trust Check stage">
          <Database size={13} />
          <span className="chip-key">Data</span>
          <span className="chip-val">{strategy?.label}</span>
        </button>
        <button type="button" className="chip" onClick={() => navigateTo('features')} title="Change engineered features on the Features & Pipeline stage">
          <Layers size={13} />
          <span className="chip-key">Features</span>
          <span className="chip-val">
            {nRatios} ratio{nRatios === 1 ? '' : 's'}
            {settings.binNumeric ? ' + bins' : ''}
          </span>
        </button>
        <button
          type="button"
          className={`chip ${winner ? 'chip-winner' : ''}`}
          onClick={() => navigateTo('arena')}
          title="The model selected by the Arena for your current setup"
        >
          <Trophy size={13} />
          <span className="chip-key">{winner ? 'Arena leader' : 'Arena'}</span>
          <span className="chip-val">{winner ? winner.model.short : anyRun ? 'no runs yet' : 'not run yet'}</span>
        </button>
      </div>
    </header>
  );
}

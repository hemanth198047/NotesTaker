import { startBlank, startWithSamples } from '../../state/actions';
import { BRAND } from '../../brand';
import { Icon } from '../../ui/Icon';

export function Welcome() {
  return (
    <div className="welcome" role="region" aria-labelledby="welcome-h">
      <img src="./icon.svg" alt="" width="64" height="64" className="welcome-mark" />
      <h1 id="welcome-h">Welcome to {BRAND.name}</h1>
      <p className="welcome-lead">{BRAND.tagline}. Write lecture notes, organise them by course, and find them again the night before the exam.</p>
      <ul className="welcome-points">
        <li><Icon name="shield" size={18} /> <span><strong>Private by default.</strong> Notes live on this device. No account needed.</span></li>
        <li><Icon name="offline" size={18} /> <span><strong>Works offline.</strong> Install it and it opens with no signal.</span></li>
        <li><Icon name="search" size={18} /> <span><strong>Fast to find.</strong> Search forgives typos and looks at tags too.</span></li>
      </ul>
      <div className="welcome-actions">
        <button type="button" className="btn btn-primary btn-lg" data-autofocus onClick={() => void startWithSamples()}>Explore with sample notes</button>
        <button type="button" className="btn btn-secondary btn-lg" onClick={() => void startBlank()}>Start with a blank slate</button>
      </div>
      <p className="muted small">The samples are ordinary notes. You can remove them all in Settings.</p>
    </div>
  );
}

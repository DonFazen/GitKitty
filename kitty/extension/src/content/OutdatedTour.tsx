// A saved tour from an older commit: what changed since then, and the choice between a fresh tour and the saved one.
import type { TourChange } from '../shared/saved-tours';
import type { TourState } from '../shared/tour';

interface Props {
  tour: TourState;
  change: TourChange;
  onFresh: () => void;
  onResume: () => void;
  onClose: () => void;
}

export function OutdatedTour({ tour, change, onFresh, onResume, onClose }: Props) {
  return (
    <div class="bubble" data-kitty="outdated">
      <h3>Your saved tour is from an older commit</h3>
      <p>
        You stopped at step {tour.currentIndex + 1} of {tour.steps.length}. The tour shows{' '}
        <strong>{tour.owner}/{tour.repo}</strong> at <code>{change.from}</code>, and the repo is now at <code>{change.to}</code>.
      </p>
      <p><a href={change.compareUrl} target="_blank" rel="noopener noreferrer" data-kitty="outdated-compare">See what changed on GitHub</a></p>
      <div class="row">
        <button data-kitty="outdated-fresh" onClick={onFresh}>Start a fresh tour</button>
        <button class="ghost" data-kitty="outdated-resume" onClick={onResume}>Resume saved tour</button>
        <button class="ghost" onClick={onClose}>Close</button>
      </div>
      <p class="hint">Kitty keeps the saved tour until the fresh one is complete.</p>
    </div>
  );
}

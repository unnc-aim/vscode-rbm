/**
 * What `rbm upgrade --dry-run` says: the upgrade it plans, from the rbm that
 * runs to the latest release, or that there is nothing to upgrade. rbm decides
 * by its index, its mirror and the order of its versions; the extension reads.
 */

/** An upgrade as rbm plans it, without changing anything. */
export interface Plan {
  /** The version that runs, `0.1.2`. */
  from: string;
  /** The release that takes its place, `0.1.3`. */
  to: string;
}

/**
 * The plan in all rbm wrote: null where it plans none, and where the rbm that
 * runs answers in no way the extension understands, as one without `upgrade`.
 */
export function planIn(said: string): Plan | null {
  const plan = /update of rbm (\S+) to (\S+) at \S/.exec(said);
  return plan ? { from: plan[1], to: plan[2] } : null;
}

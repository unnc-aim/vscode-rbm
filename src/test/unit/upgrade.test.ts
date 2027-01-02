import assert from "node:assert/strict";
import { test } from "node:test";
import { planIn } from "../../rbm/upgrade.ts";

/** What `rbm upgrade --dry-run` writes first, as rbm pads the label of a status. */
const CHECKING = "    Checking rbm 0.1.2 against the latest release\n";

test("an upgrade is read from what rbm plans: the version that runs, and the release that takes its place", () => {
  assert.deepEqual(
    planIn(
      `${CHECKING}    Planned    update of rbm 0.1.2 to 0.1.3 at /usr/local/bin/rbm\n`,
    ),
    { from: "0.1.2", to: "0.1.3" },
  );
  // A beta to its release, and a release to a beta, as rbm spells them.
  assert.deepEqual(
    planIn("update of rbm 0.1.3-beta.2 to 0.1.3 at /usr/bin/rbm"),
    {
      from: "0.1.3-beta.2",
      to: "0.1.3",
    },
  );
  assert.deepEqual(
    planIn("update of rbm 0.1.3 to 0.1.4-beta.1 at /usr/bin/rbm"),
    {
      from: "0.1.3",
      to: "0.1.4-beta.1",
    },
  );
});

test("nothing is read where rbm plans nothing, or could not tell", () => {
  assert.equal(
    planIn(
      `${CHECKING}note: nothing to upgrade: rbm 0.1.2 is the latest release\n`,
    ),
    null,
  );
  assert.equal(
    planIn(
      `${CHECKING}note: nothing to upgrade: rbm 0.1.2 is newer than the latest release, 0.1.2\n`,
    ),
    null,
  );
  // Not where the installer puts it; an rbm without `upgrade`; nothing at all.
  assert.equal(
    planIn(
      "error: /usr/bin/rbm is not where the installer of rbm puts it\nhelp: upgrade it as it was installed: by its package manager, or by running install.sh again\n",
    ),
    null,
  );
  assert.equal(planIn("error: unrecognized subcommand 'upgrade'\n"), null);
  assert.equal(planIn(""), null);
});

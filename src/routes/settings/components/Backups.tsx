import type { WriteAccess } from "../../../client/access";
import { type LastBackup, useLastBackup } from "../../../client/settings";
import { DataCard, Row, Section } from "../../../components/shell/Section";
import { formatDate } from "../../../lib/dates";

function Finished({ backup: { finishedAt, missingPhotos } }: { backup: LastBackup }) {
  return (
    <>
      <span className="block">{formatDate(finishedAt)}</span>
      {missingPhotos > 0 && (
        <span className="block">{missingPhotos === 1 ? "1 photo was missing from it." : `${missingPhotos} photos were missing from it.`}</span>
      )}
    </>
  );
}

/** Settings › Backups (spec §3.8), for the admin. It states a fact and never judges it: how often is enough is up to them. */
export function Backups({ access }: { access: WriteAccess }) {
  const last = useLastBackup(access.canChange);
  return (
    <Section title="Backups">
      <p className="px-1 text-fg-subtle text-sm">This shows when Tally's backup command last finished. Tally can't tell whether the file was kept.</p>
      <DataCard>
        {!access.canChange ? (
          <Row label="Last backup" description={access.changeReason} />
        ) : last.error !== undefined ? (
          <Row label="Last backup" description={<span className="text-fg-danger">{last.error}</span>} />
        ) : last.data === undefined ? (
          <Row label="Last backup" description="Loading…" />
        ) : last.data === null ? (
          <Row
            label="Last backup"
            description="None recorded with this data. Backups made by an older version of Tally, or without the backup command, don't show here."
          />
        ) : (
          <Row label="Last backup" description={<Finished backup={last.data} />} />
        )}
      </DataCard>
    </Section>
  );
}

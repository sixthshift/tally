import { Badge } from "@sixthshift/design-system/badge";
import { Button } from "@sixthshift/design-system/button";
import { Message } from "@sixthshift/design-system/message";
import type { WriteAccess } from "../../../client/access";
import { type PersonView, useDeviceLink, usePeople } from "../../../client/settings";
import { SMALL_BADGE } from "../../../components/card/StatusBadge";
import { DataCard, Row, Section } from "../../../components/shell/Section";
import { WRAP_LG } from "../../../components/ui/narrow";
import { formatDate } from "../../../lib/dates";
import { LinkBox } from "./LinkBox";

function Person({ person, meId, access }: { person: PersonView; meId: string; access: WriteAccess }) {
  const link = useDeviceLink(person.id);
  return (
    <div className="flex flex-col">
      <Row
        label={
          <span className="flex flex-wrap items-center gap-2">
            {person.name}
            {person.id === meId && <span className="font-normal text-fg-subtle text-sm">(you)</span>}
            {person.isAdmin && (
              <Badge variant="soft" intent="neutral" size="sm" className={SMALL_BADGE}>
                Admin
              </Badge>
            )}
          </span>
        }
        description={`Joined ${formatDate(person.createdAt)}`}
      >
        {/* Your own is Add a device, under Devices. */}
        {person.id !== meId && (
          <Button
            type="button"
            variant="outline"
            intent="neutral"
            size="lg"
            className={WRAP_LG}
            disabled={!access.canChange}
            loading={link.busy}
            aria-label={`Device link for ${person.name}`}
            onClick={() => void link.make()}
          >
            Device link
          </Button>
        )}
      </Row>
      {(link.link !== undefined || link.error !== undefined) && (
        <div className="px-4 pb-3">
          {link.error !== undefined && <Message intent="danger">{link.error}</Message>}
          {link.link !== undefined && (
            <LinkBox label={`Device link for ${person.name}`} url={link.link.url} expiresAt={link.link.expiresAt} shareTitle="Sign in to Tally" />
          )}
        </div>
      )}
    </div>
  );
}

/** Settings › People (spec §3.7): the admin's way back in for someone who lost every device. */
export function People({ meId, access }: { meId: string; access: WriteAccess }) {
  const people = usePeople(access.canChange);
  return (
    <Section title="People">
      <p className="px-1 text-fg-subtle text-sm">
        Everyone on this Tally. Someone who has lost every device gets back in with a device link made here: send it to them, and it works once, for 15 minutes.
        Making one asks for your own passkey first.
      </p>
      <DataCard>
        {!access.canChange ? (
          <Row label="People" description={access.changeReason} />
        ) : people.error !== undefined ? (
          <Row label="People" description={<span className="text-fg-danger">{people.error}</span>} />
        ) : people.data === undefined ? (
          <Row label="People" description="Loading…" />
        ) : (
          people.data.map((person) => <Person key={person.id} person={person} meId={meId} access={access} />)
        )}
      </DataCard>
    </Section>
  );
}

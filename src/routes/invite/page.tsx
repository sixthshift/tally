import { Button } from "@sixthshift/design-system/button";
import { Message } from "@sixthshift/design-system/message";
import { usePageSession } from "../../client/auth";
import { useInviteLook, useJoin, useRegister, useSignInHere } from "../../client/authFlows";
import { DeadLink } from "../../components/auth/DeadLink";
import { NameStep, PASSKEY_HINT } from "../../components/auth/NameStep";
import { AuthPage, AuthPending } from "../../components/shell/AuthPage";
import { AppLink } from "../../components/ui/AppLink";
import { DEAD_LINK, type InviteNames } from "../../domain/auth";
import { Route } from "./route";

export function InvitePage() {
  const { token } = Route.useParams();
  return <Invite key={token} token={token} />;
}

function Invite({ token }: { token: string }) {
  const session = usePageSession();
  const invite = useInviteLook(token);
  if (session.isPending || invite === "checking") {
    return (
      <AuthPage title="Join a wallet">
        <AuthPending />
      </AuthPage>
    );
  }
  const me = session.data?.user.name;
  if (invite === "dead") {
    return (
      <AuthPage title="Join a wallet">
        {me === undefined ? (
          <DeadLink />
        ) : (
          <>
            <Message intent="danger" role="alert">
              {DEAD_LINK}
            </Message>
            <Button asChild variant="outline" intent="neutral" size="xl" className="w-full">
              <AppLink href="/">Back to cards</AppLink>
            </Button>
          </>
        )}
      </AuthPage>
    );
  }
  if (me !== undefined) {
    return (
      <AuthPage
        title="Join a wallet"
        lead={
          <>
            You're signed in as {me}.{" "}
            {invite === "unknown" ? (
              "Join the wallet you were invited to?"
            ) : (
              <>
                <Invited {...invite} /> Join it?
              </>
            )}{" "}
            Its cards will show alongside yours.
          </>
        }
      >
        <JoinAsMember token={token} />
      </AuthPage>
    );
  }
  return (
    <AuthPage
      title="Join a wallet"
      lead={
        <>
          {invite === "unknown" ? "You've been invited to share gift cards." : <Invited {...invite} />} Everyone in the wallet sees its cards and their
          balances.
        </>
      }
    >
      <JoinAsNewPerson token={token} />
    </AuthPage>
  );
}

/** People chose these names. `bdi` stops one written right to left, or holding a direction mark, from reordering the sentence. */
function Invited({ inviterName, walletName }: InviteNames) {
  return (
    <>
      <bdi>{inviterName}</bdi> invited you to the wallet “<bdi>{walletName}</bdi>”.
    </>
  );
}

function JoinAsMember({ token }: { token: string }) {
  const { join, busy, error } = useJoin(token);
  return (
    <>
      {error !== undefined && (
        <Message intent="danger" role="alert">
          {error}
        </Message>
      )}
      <Button type="button" variant="solid" intent="brand" size="xl" className="w-full" onClick={() => void join()} loading={busy} disabled={busy}>
        Join wallet
      </Button>
    </>
  );
}

function JoinAsNewPerson({ token }: { token: string }) {
  const { name, setName, register, busy, error } = useRegister(token);
  const here = useSignInHere();
  if (error === DEAD_LINK) return <DeadLink />;
  return (
    <>
      <NameStep name={name} setName={setName} onSubmit={() => void register()} busy={busy} disabled={here.busy} error={error} hint={PASSKEY_HINT} />
      <p className="border-border-subtle border-t pt-4 text-center text-sm">Already use Tally?</p>
      {/* Not a link to the sign-in page, which would lose the invite. */}
      {here.error !== undefined && (
        <Message intent="danger" role="alert">
          {here.error}
        </Message>
      )}
      <Button
        type="button"
        variant="outline"
        intent="neutral"
        size="xl"
        className="w-full"
        onClick={() => void here.signIn()}
        loading={here.busy}
        disabled={here.busy || busy}
      >
        Sign in with a passkey
      </Button>
    </>
  );
}

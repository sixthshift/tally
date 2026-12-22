import { Button } from "@sixthshift/design-system/button";
import { Message } from "@sixthshift/design-system/message";
import { HAS_PASSKEY, usePageSession } from "../../client/auth";
import { useAddDevice } from "../../client/authFlows";
import { DeadLink } from "../../components/auth/DeadLink";
import { HasPasskey } from "../../components/auth/HasPasskey";
import { PASSKEY_HINT } from "../../components/auth/NameStep";
import { SignOutButton } from "../../components/auth/SignOutButton";
import { AuthPage, AuthPending } from "../../components/shell/AuthPage";
import { DEAD_LINK } from "../../domain/auth";
import { Route } from "./route";

export function LinkPage() {
  const { token } = Route.useParams();
  const session = usePageSession();
  if (session.isPending) {
    return (
      <AuthPage title="Add this device">
        <AuthPending />
      </AuthPage>
    );
  }
  if (session.data) {
    // A passkey made here would go to whoever is signed in, not the link's owner.
    return (
      <AuthPage title="Add this device" lead={`This device is signed in as ${session.data.user.name}. Sign out first, then open the link again.`}>
        <SignOutButton className="w-full" />
      </AuthPage>
    );
  }
  return (
    <AuthPage title="Add this device" lead="Make a passkey on this device to sign in to your Tally account. The link works once, for 15 minutes.">
      <AddDevice token={token} />
    </AuthPage>
  );
}

function AddDevice({ token }: { token: string }) {
  const { addDevice, busy, error } = useAddDevice(token);
  if (error === DEAD_LINK) return <DeadLink />;
  if (error === HAS_PASSKEY) return <HasPasskey />;
  return (
    <>
      {error !== undefined && (
        <Message intent="danger" role="alert">
          {error}
        </Message>
      )}
      <Button type="button" variant="solid" intent="brand" size="xl" className="w-full" onClick={() => void addDevice()} loading={busy} disabled={busy}>
        Create passkey
      </Button>
      <p className="text-center text-fg-subtle text-sm">{PASSKEY_HINT}</p>
    </>
  );
}

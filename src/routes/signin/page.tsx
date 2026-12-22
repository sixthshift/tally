import { Button } from "@sixthshift/design-system/button";
import { Message } from "@sixthshift/design-system/message";
import { useEffect, useState } from "react";
import { finishSignOut, usePageSession, useSignOutOwed } from "../../client/auth";
import { useSignIn } from "../../client/authFlows";
import { useLocalCopy } from "../../client/data";
import { SignOutButton } from "../../components/auth/SignOutButton";
import { AuthPage, AuthPending } from "../../components/shell/AuthPage";
import { AppLink } from "../../components/ui/AppLink";

export function SignInPage() {
  const session = usePageSession();
  const copy = useLocalCopy();
  const signOutOwed = useSignOutOwed() !== undefined;
  if (session.isPending) {
    return (
      <AuthPage title="Sign in">
        <AuthPending />
      </AuthPage>
    );
  }
  if (session.data) {
    return (
      <AuthPage title="Sign in" lead={`You're signed in as ${session.data.user.name}.`}>
        <SignedIn />
      </AuthPage>
    );
  }
  return (
    <AuthPage
      title="Sign in"
      lead="Tally signs you in with a passkey saved on this device."
      foot={
        copy.present && !signOutOwed ? (
          <AppLink href="/" className="inline-flex min-h-11 items-center underline underline-offset-2">
            Look at the cards on this phone without signing in
          </AppLink>
        ) : (
          "New here? Ask whoever runs your Tally for an invite link. On a new phone, make a device link in Settings › Devices on one you already use."
        )
      }
    >
      <SignIn />
    </AuthPage>
  );
}

function SignIn() {
  const { signIn, busy, error } = useSignIn();
  return (
    <>
      {error !== undefined && (
        <Message intent="danger" role="alert">
          {error}
        </Message>
      )}
      <Button type="button" variant="solid" intent="brand" size="xl" className="w-full" onClick={() => void signIn()} loading={busy} disabled={busy}>
        Sign in with a passkey
      </Button>
      {import.meta.env.DEV && <DevSignIn />}
    </>
  );
}

/**
 * Dev only, and only when the server runs with TALLY_DEV_LOGIN=1
 * (src/routes/api/devLogin.ts). Compiled out of production builds.
 */
function DevSignIn() {
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fetch("/api/dev/signin")
      .then((r) => setEnabled(r.status === 204))
      .catch(() => setEnabled(false));
  }, []);
  if (!enabled) return null;
  const signIn = async () => {
    setBusy(true);
    if (!(await finishSignOut())) return setBusy(false);
    const r = await fetch("/api/dev/signin", { method: "POST" });
    if (r.ok) window.location.assign("/");
    else setBusy(false);
  };
  return (
    <Button type="button" variant="outline" intent="neutral" size="xl" className="w-full" onClick={() => void signIn()} loading={busy} disabled={busy}>
      Skip passkey (dev)
    </Button>
  );
}

function SignedIn() {
  return (
    <div className="flex flex-col gap-2">
      <Button asChild variant="solid" intent="brand" size="xl" className="w-full">
        <AppLink href="/">Open Tally</AppLink>
      </Button>
      <SignOutButton variant="ghost" className="w-full" />
    </div>
  );
}

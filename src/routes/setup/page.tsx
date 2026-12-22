import { Button } from "@sixthshift/design-system/button";
import { usePageSession } from "../../client/auth";
import { useRegister } from "../../client/authFlows";
import { DeadLink } from "../../components/auth/DeadLink";
import { NameStep, PASSKEY_HINT } from "../../components/auth/NameStep";
import { AuthPage, AuthPending } from "../../components/shell/AuthPage";
import { AppLink } from "../../components/ui/AppLink";
import { DEAD_LINK } from "../../domain/auth";
import { Route } from "./route";

export function SetupPage() {
  const { token } = Route.useSearch();
  const session = usePageSession();
  if (session.isPending) {
    return (
      <AuthPage title="Set up Tally">
        <AuthPending />
      </AuthPage>
    );
  }
  if (session.data) {
    return (
      <AuthPage title="Tally is set up" lead={`You're signed in as ${session.data.user.name}.`}>
        <Button asChild variant="solid" intent="brand" size="xl" className="w-full">
          <AppLink href="/">Open Tally</AppLink>
        </Button>
      </AuthPage>
    );
  }
  return (
    <AuthPage title="Set up Tally" lead="You'll be the first person here. Tally makes you a wallet called Home, where your cards will live.">
      <SetupForm token={token} />
    </AuthPage>
  );
}

function SetupForm({ token }: { token: string }) {
  const { name, setName, register, busy, error } = useRegister(token);
  // Nobody can send one: only the server makes setup links.
  if (error === DEAD_LINK) return <DeadLink otherwise="restart Tally and use the newest link in its log" />;
  return <NameStep name={name} setName={setName} onSubmit={() => void register()} busy={busy} error={error} hint={PASSKEY_HINT} />;
}

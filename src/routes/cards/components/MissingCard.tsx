import { Button } from "@sixthshift/design-system/button";
import { EmptyState } from "../../../components/shell/EmptyState";
import { AppLink } from "../../../components/ui/AppLink";

/** A card address the phone has no card for: deleted, moved out of your wallets, or never yours. */
export function MissingCard() {
  return (
    <EmptyState
      title="This card isn't here"
      body="It may have been deleted, or moved to a wallet you're not in. Activity says who did that. If its whole wallet has gone, ask one of the wallet's owners."
      action={
        <Button asChild variant="outline" intent="neutral" size="xl">
          <AppLink href="/">Back to cards</AppLink>
        </Button>
      }
    />
  );
}

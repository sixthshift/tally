import { Button } from "@sixthshift/design-system/button";
import { Message } from "@sixthshift/design-system/message";
import { DEAD_LINK } from "../../domain/auth";
import { AppLink } from "../ui/AppLink";

/**
 * A dead link, for someone signed out (spec §3.7). It may be dead because they
 * used it and never got the answer, so it leads to signing in. The page can't
 * tell, and says the same to everyone.
 */
export function DeadLink({ otherwise = "ask for a new link" }: { otherwise?: string }) {
  return (
    <>
      <Message intent="danger" role="alert">
        {DEAD_LINK}
      </Message>
      <p>If you've already used it on this device, sign in. If not, {otherwise}.</p>
      <Button asChild variant="solid" intent="brand" size="xl" className="w-full">
        <AppLink href="/signin">Sign in</AppLink>
      </Button>
    </>
  );
}

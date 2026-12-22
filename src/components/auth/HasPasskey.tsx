import { Button } from "@sixthshift/design-system/button";
import { Message } from "@sixthshift/design-system/message";
import { HAS_PASSKEY } from "../../client/auth";
import { AppLink } from "../ui/AppLink";

/** A device link's Create passkey, refused by a device that already has one for the account (spec §3.7). */
export function HasPasskey() {
  return (
    <>
      <Message intent="warning" role="alert">
        {HAS_PASSKEY}
      </Message>
      <Button asChild variant="solid" intent="brand" size="xl" className="w-full">
        <AppLink href="/signin">Sign in</AppLink>
      </Button>
    </>
  );
}

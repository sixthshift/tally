// Wallets and their members (docs/spec.md §2, §3.7): the shapes the server
// returns and the inputs its functions validate. Client-safe.
import { z } from "zod";

export const ROLES = ["owner", "member"] as const;
export type Role = (typeof ROLES)[number];

export type MemberView = { userId: string; name: string; role: Role };

/** A wallet as one of its members sees it: their own role, and everyone in it. */
export type WalletView = { id: string; name: string; role: Role; members: MemberView[]; createdAt: string };

/** A deleted wallet, for the people who can restore it (docs/spec.md §7.2). `cardCount` leaves out cards deleted before it was. */
export type DeletedWalletView = { id: string; name: string; deletedAt: string; cardCount: number };

/** What a fresh setup calls its first wallet (§3.1). */
export const FIRST_WALLET_NAME = "Home";

/** A person's or a wallet's name: trimmed, 1 to 80 characters. */
export const Name = z.string().trim().min(1, "Enter a name").max(80, "Keep it under 80 characters");

const Id = z.uuid();

export const WalletIdInput = z.object({ walletId: Id });
export const CreateWalletInput = z.object({ name: Name });
export const RenameWalletInput = z.object({ walletId: Id, name: Name });
export const MemberInput = z.object({ walletId: Id, userId: Id });
export const SetRoleInput = z.object({ walletId: Id, userId: Id, role: z.enum(ROLES) });

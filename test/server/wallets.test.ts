import { expect, test } from "vitest";
import walletRepo from "../../src/db/models/wallet/repo";
import { requireMember, walletIdsOf } from "../../src/server/authz";
import { getSnapshot } from "../../src/server/fns/snapshot";
import { createWallet, deleteWallet, leaveWallet, removeMember, renameWallet, setRole } from "../../src/server/fns/wallets";
import { person } from "../helpers/people";
import { expectSameRefusal, refusalOf } from "../helpers/refusal";
import { asUser, callServerFn, useTempDataDir } from "../helpers/server";

useTempDataDir();

const random = () => crypto.randomUUID();

/** Ann owns "Ann's wallet" with Bob as a member; Eve has a wallet of her own. */
async function household() {
  const ann = await person("Ann");
  const bob = await person("Bob");
  const eve = await person("Eve");
  walletRepo.addMember(ann.walletId, bob.id, "member");
  return { ann, bob, eve };
}

test("every wallet function needs a session", async () => {
  const { ann } = await household();
  for (const call of [
    () => callServerFn(getSnapshot),
    () => callServerFn(createWallet, { name: "X" }),
    () => callServerFn(renameWallet, { walletId: ann.walletId, name: "X" }),
    () => callServerFn(deleteWallet, { walletId: ann.walletId }),
    () => callServerFn(leaveWallet, { walletId: ann.walletId }),
    () => callServerFn(removeMember, { walletId: ann.walletId, userId: ann.id }),
    () => callServerFn(setRole, { walletId: ann.walletId, userId: ann.id, role: "member" }),
  ]) {
    expect(await refusalOf(call)).toEqual({ status: 401, message: "Sign in to continue" });
  }
});

test("someone else's wallet id is refused exactly like a random id, by every function that takes one", async () => {
  const { ann, bob, eve } = await household();
  const as = asUser(eve.cookie);
  await expectSameRefusal(
    () => as(renameWallet, { walletId: ann.walletId, name: "Mine" }),
    () => as(renameWallet, { walletId: random(), name: "Mine" })
  );
  await expectSameRefusal(
    () => as(deleteWallet, { walletId: ann.walletId }),
    () => as(deleteWallet, { walletId: random() })
  );
  await expectSameRefusal(
    () => as(leaveWallet, { walletId: ann.walletId }),
    () => as(leaveWallet, { walletId: random() })
  );
  await expectSameRefusal(
    () => as(removeMember, { walletId: ann.walletId, userId: bob.id }),
    () => as(removeMember, { walletId: random(), userId: bob.id })
  );
  await expectSameRefusal(
    () => as(setRole, { walletId: ann.walletId, userId: bob.id, role: "owner" }),
    () => as(setRole, { walletId: random(), userId: bob.id, role: "owner" })
  );
  // Within your own wallet, someone who is not in it is refused like a random person.
  const annAs = asUser(ann.cookie);
  await expectSameRefusal(
    () => annAs(removeMember, { walletId: ann.walletId, userId: eve.id }),
    () => annAs(removeMember, { walletId: ann.walletId, userId: random() })
  );
  await expectSameRefusal(
    () => annAs(setRole, { walletId: ann.walletId, userId: eve.id, role: "owner" }),
    () => annAs(setRole, { walletId: ann.walletId, userId: random(), role: "owner" })
  );
  expect(walletRepo.get(ann.walletId)?.name).toBe("Ann's wallet");
});

test("a deleted wallet is refused like one that never existed", async () => {
  const { ann } = await household();
  await asUser(ann.cookie)(deleteWallet, { walletId: ann.walletId });
  await expectSameRefusal(
    () => asUser(ann.cookie)(renameWallet, { walletId: ann.walletId, name: "Back" }),
    () => asUser(ann.cookie)(renameWallet, { walletId: random(), name: "Back" })
  );
  expect((await asUser(ann.cookie)(getSnapshot)).wallets).toEqual([]);
  expect(walletIdsOf(ann.id)).toEqual([]);
});

test("requireMember: members pass, owners-only refuses plain members as 403", async () => {
  const { ann, bob, eve } = await household();
  expect(requireMember(bob.id, ann.walletId)).toEqual({ walletId: ann.walletId, role: "member", joinedAt: expect.any(String) });
  expect(requireMember(ann.id, ann.walletId, "owner")).toEqual({ walletId: ann.walletId, role: "owner", joinedAt: expect.any(String) });
  expect(() => requireMember(bob.id, ann.walletId, "owner")).toThrow(expect.objectContaining({ status: 403 }));
  expect(() => requireMember(eve.id, ann.walletId)).toThrow(expect.objectContaining({ status: 404, message: "Not found" }));
  expect(walletIdsOf(bob.id).sort()).toEqual([ann.walletId, bob.walletId].sort());
});

test("a member can't rename, delete, invite or manage members", async () => {
  const { ann, bob } = await household();
  const as = asUser(bob.cookie);
  for (const call of [
    () => as(renameWallet, { walletId: ann.walletId, name: "Bob's now" }),
    () => as(deleteWallet, { walletId: ann.walletId }),
    () => as(removeMember, { walletId: ann.walletId, userId: ann.id }),
    () => as(setRole, { walletId: ann.walletId, userId: bob.id, role: "owner" }),
  ]) {
    expect((await refusalOf(call)).status).toBe(403);
  }
});

test("create, rename and delete a wallet", async () => {
  const ann = await person("Ann");
  const as = asUser(ann.cookie);
  const created = await as(createWallet, { name: "  Work  " });
  expect(created).toMatchObject({ name: "Work", role: "owner", members: [{ userId: ann.id, role: "owner" }] });
  expect(await as(renameWallet, { walletId: created.id, name: "Office" })).toMatchObject({ id: created.id, name: "Office" });
  expect(await as(deleteWallet, { walletId: created.id })).toEqual({ ok: true });
  expect((await as(getSnapshot)).wallets.map((w) => w.name)).toEqual(["Ann's wallet"]);
});

test("the last owner can't leave, be removed or be demoted; a second owner unblocks it", async () => {
  const { ann, bob } = await household();
  const as = asUser(ann.cookie);
  expect((await refusalOf(() => as(leaveWallet, { walletId: ann.walletId }))).status).toBe(409);
  expect((await refusalOf(() => as(removeMember, { walletId: ann.walletId, userId: ann.id }))).status).toBe(409);
  expect((await refusalOf(() => as(setRole, { walletId: ann.walletId, userId: ann.id, role: "member" }))).status).toBe(409);
  expect(await as(setRole, { walletId: ann.walletId, userId: bob.id, role: "owner" })).toEqual({ ok: true });
  expect(await as(leaveWallet, { walletId: ann.walletId })).toEqual({ ok: true });
  expect(walletRepo.roleOf(ann.walletId, ann.id)).toBeNull();
});

test("an owner removes a member; a member leaves", async () => {
  const { ann, bob } = await household();
  expect(await asUser(bob.cookie)(leaveWallet, { walletId: ann.walletId })).toEqual({ ok: true });
  walletRepo.addMember(ann.walletId, bob.id, "member");
  expect(await asUser(ann.cookie)(removeMember, { walletId: ann.walletId, userId: bob.id })).toEqual({ ok: true });
  expect(walletRepo.roleOf(ann.walletId, bob.id)).toBeNull();
});

test("inputs are validated", async () => {
  const ann = await person("Ann");
  await expect(asUser(ann.cookie)(createWallet, { name: "" })).rejects.toThrow();
  await expect(asUser(ann.cookie)(renameWallet, { walletId: "not-a-uuid", name: "X" } as never)).rejects.toThrow();
});

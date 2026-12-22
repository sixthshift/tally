import type { CardWithBalance } from "../../domain/card";
import type { WalletView } from "../../domain/wallet";
import { FAB_CLEARANCE_CLASS } from "../shell/AppShell";
import { DataCard } from "../shell/Section";
import { CardRow } from "./CardRow";

/**
 * Cards as rows in one elevated list, each a link to its page. The wallet's
 * name shows only when the person is in more than one (spec §3.5).
 */
export function CardList({
  cards,
  wallets,
  label,
  clearFab = false,
}: {
  cards: readonly CardWithBalance[];
  wallets: readonly WalletView[];
  label: string;
  /** Keep the balances clear of the page's floating action (Home's Add card). */
  clearFab?: boolean;
}) {
  const walletNames = wallets.length > 1 ? new Map(wallets.map((wallet) => [wallet.id, wallet.name])) : undefined;
  return (
    <DataCard>
      <ul aria-label={label} className="flex flex-col divide-y divide-border-subtle">
        {cards.map((card) => (
          <li key={card.id}>
            <CardRow
              href={`/cards/${card.id}`}
              merchant={card.merchant}
              label={card.label ?? undefined}
              balanceCents={card.balanceCents}
              currency={card.currency}
              walletName={walletNames?.get(card.walletId)}
              status={card.status}
              daysToExpiry={card.daysToExpiry}
              className={clearFab ? FAB_CLEARANCE_CLASS : undefined}
            />
          </li>
        ))}
      </ul>
    </DataCard>
  );
}

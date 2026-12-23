import type { CardWithBalance } from "../../domain/card";
import type { WalletView } from "../../domain/wallet";
import { CardRow } from "./CardRow";

/**
 * Cards as they sit in a wallet: each overlaps the one behind it, with its
 * shop, label and balance showing. A wide window has room to lay them out. The wallet's name shows only when the person
 * is in more than one (spec §3.5).
 */
export function CardList({ cards, wallets, label }: { cards: readonly CardWithBalance[]; wallets: readonly WalletView[]; label: string }) {
  const walletNames = wallets.length > 1 ? new Map(wallets.map((wallet) => [wallet.id, wallet.name])) : undefined;
  return (
    <ul aria-label={label} className="flex flex-col md:grid md:grid-cols-2 md:gap-5 xl:grid-cols-3">
      {cards.map((card) => (
        // The focused card comes forward, or the next would cover the end of its ring.
        <li
          key={card.id}
          className="relative -mt-3 rounded-xl shadow-[0_-2px_10px_rgb(0_0_0/0.18)] first:mt-0 first:shadow-none focus-within:z-1 md:mt-0 md:shadow-md md:transition-transform md:hover:-translate-y-1 md:first:shadow-md"
        >
          <CardRow
            href={`/cards/${card.id}`}
            merchant={card.merchant}
            label={card.label ?? undefined}
            balanceCents={card.balanceCents}
            currency={card.currency}
            walletName={walletNames?.get(card.walletId)}
            status={card.status}
            daysToExpiry={card.daysToExpiry}
            className="pb-6 md:pb-4"
          />
        </li>
      ))}
    </ul>
  );
}

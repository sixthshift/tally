/** A card as one name, its label in brackets: "Myer (Birthday)". */
export function cardName({ merchant, label }: { merchant: string; label: string | null }): string {
  return label === null ? merchant : `${merchant} (${label})`;
}

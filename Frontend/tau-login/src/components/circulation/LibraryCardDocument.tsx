import logo from "@/assets/images/Logo.svg";
import { designCopy } from "@/shared/designCopy";
import { cardNumberText, dateText, roleText, tc, type CardInfo } from "@/features/circulation/api";
import Barcode from "./Barcode";

/** The library card at ID-1 proportions (85.6 × 54 mm); every size follows the card's own width. */
export default function LibraryCardDocument({ card }: { card: CardInfo }) {
  const blocked = card.status === "blocked";
  return (
    <div className="tau-card-frame">
      <article className="tau-card" aria-label={`${tc("card.document")} ${cardNumberText(card.number)}`}>
        <header>
          <img src={logo} alt="TAU" />
          <div><strong>{designCopy().university}</strong><span>{designCopy().brand}</span></div>
        </header>
        <div className="tau-card__title">{tc("card.document")}</div>
        <div className="tau-card__name">{card.full_name}</div>
        <dl>
          <div><dt>{roleText(card.role) || "TAU"}</dt><dd>{[card.faculty, card.group_name].filter(Boolean).join(" · ")}</dd></div>
          <div><dt>{tc("card.issued")}</dt><dd>{dateText(card.issued_at)}</dd></div>
        </dl>
        <footer>
          <div className="tau-card__number"><span>{tc("card.number")}</span><strong>{cardNumberText(card.number)}</strong></div>
          <Barcode value={card.number} className="tau-card__barcode" />
        </footer>
        {blocked ? <div className="tau-card__blocked">{tc("card.blocked")}</div> : null}
      </article>
    </div>
  );
}

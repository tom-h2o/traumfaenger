import type { ReactNode } from "react";
import { formatDate, isNightNote, type Dream } from "@/lib/dream";
import styles from "./DreamCard.module.css";

const GROUPS: { label: string; pick: (dream: Dream) => string[] }[] = [
  { label: "Personen", pick: (dream) => dream.people },
  { label: "Orte", pick: (dream) => dream.places },
  { label: "Gefühle", pick: (dream) => dream.feelings },
  { label: "Seltsames", pick: (dream) => dream.oddities },
];

/** A dream in full: title, date, summary and its keywords. */
export function DreamCard({
  dream,
  picture,
}: {
  dream: Dream;
  /** The dream's picture in full width, above everything else. */
  picture?: ReactNode;
}) {
  const groups = GROUPS.map((group) => ({ ...group, tags: group.pick(dream) })).filter(
    (group) => group.tags.length > 0,
  );
  const note = isNightNote(dream);
  const title = note ? "Nachtnotiz" : dream.title;
  return (
    <article className={`glass card ${styles.card}`}>
      {picture}
      <header>
        <p className="dim small">
          {formatDate(dream.date)}
          {dream.lucid && <span className={styles.lucid}>luzid</span>}
        </p>
        <h2>{title}</h2>
      </header>
      {note && (
        <>
          <p>{dream.nightNote}</p>
          <p className="dim small">Nachts geflüstert. Erzähl den Traum im Morgenmodus, dann wird daraus ein Eintrag.</p>
        </>
      )}
      {dream.summary && <p>{dream.summary}</p>}
      {groups.map((group) => (
        <div key={group.label} className={styles.group}>
          <span className="dim small">{group.label}</span>
          <div className="chips">
            {group.tags.map((tag) => (
              <span key={tag} className="chip">
                {tag}
              </span>
            ))}
          </div>
        </div>
      ))}
      {dream.relation && (
        <p className="dim small">
          <span className="amber">Möglicher Bezug:</span> {dream.relation}
        </p>
      )}
      {dream.clarity !== null && (
        <p className="dim small" aria-label={`Klarheit ${dream.clarity} von 5`}>
          Klarheit{" "}
          <span className={styles.clarity} aria-hidden="true">
            {"●".repeat(dream.clarity)}
            <span className={styles.clarityRest}>{"●".repeat(5 - dream.clarity)}</span>
          </span>
        </p>
      )}
    </article>
  );
}

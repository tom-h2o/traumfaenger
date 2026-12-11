import { formatDate, type Dream } from "@/lib/dream";
import styles from "./DreamCard.module.css";

const GROUPS: { label: string; pick: (dream: Dream) => string[] }[] = [
  { label: "Personen", pick: (dream) => dream.people },
  { label: "Orte", pick: (dream) => dream.places },
  { label: "Gefühle", pick: (dream) => dream.feelings },
  { label: "Seltsames", pick: (dream) => dream.oddities },
];

/** A dream as a card: title, date, summary and its keywords. */
export function DreamCard({
  dream,
  onTag,
  activeTag,
  href,
}: {
  dream: Dream;
  /** Makes the keywords tappable. */
  onTag?: (tag: string) => void;
  activeTag?: string | null;
  /** Makes the title a link to the full entry. */
  href?: string;
}) {
  const groups = GROUPS.map((group) => ({ ...group, tags: group.pick(dream) })).filter(
    (group) => group.tags.length > 0,
  );
  return (
    <article className={`glass card ${styles.card}`}>
      <header>
        <p className="dim small">
          {formatDate(dream.date)}
          {dream.lucid && <span className={styles.lucid}>luzid</span>}
        </p>
        <h2>{href ? <a href={href}>{dream.title}</a> : dream.title}</h2>
      </header>
      {dream.summary && <p>{dream.summary}</p>}
      {groups.map((group) => (
        <div key={group.label} className={styles.group}>
          <span className="dim small">{group.label}</span>
          <div className="chips">
            {group.tags.map((tag) =>
              onTag ? (
                <button key={tag} className="chip" aria-pressed={activeTag === tag} onClick={() => onTag(tag)}>
                  {tag}
                </button>
              ) : (
                <span key={tag} className="chip">
                  {tag}
                </span>
              ),
            )}
          </div>
        </div>
      ))}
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

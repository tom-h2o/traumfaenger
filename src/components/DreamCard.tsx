import type { ReactNode } from "react";
import { formatDate, imagePath, isNightNote, type Dream } from "@/lib/dream";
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
  picture,
  thumb = false,
  onPicture,
}: {
  dream: Dream;
  /** Makes the keywords tappable. */
  onTag?: (tag: string) => void;
  activeTag?: string | null;
  /** Makes the title a link to the full entry. */
  href?: string;
  /** The dream's picture in full width, above everything else. */
  picture?: ReactNode;
  /** Shows the picture small beside the title instead. */
  thumb?: boolean;
  /** Makes the small picture tappable, to show it large. */
  onPicture?: () => void;
}) {
  const groups = GROUPS.map((group) => ({ ...group, tags: group.pick(dream) })).filter(
    (group) => group.tags.length > 0,
  );
  const note = isNightNote(dream);
  const title = note ? "Nachtnotiz" : dream.title;
  const image = thumb ? imagePath(dream) : null;
  return (
    <article className={`glass card ${styles.card}`}>
      {picture}
      <header className={styles.header}>
        <div>
          <p className="dim small">
            {formatDate(dream.date)}
            {dream.lucid && <span className={styles.lucid}>luzid</span>}
          </p>
          <h2>{href ? <a href={href}>{title}</a> : title}</h2>
        </div>
        {/* A plain image: it is private and comes through the app's own sign-in. */}
        {image &&
          (onPicture ? (
            <button className={styles.thumbButton} onClick={onPicture} aria-label="Bild groß ansehen">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className={styles.thumb} src={image} alt="" loading="lazy" />
            </button>
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img className={styles.thumb} src={image} alt="" loading="lazy" />
          ))}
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

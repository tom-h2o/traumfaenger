import { imagePath, type Dream } from "./dream";

/** The pictures of these dreams, in the dreams' order, for the large view. */
export function picturesOf(dreams: Dream[]): { id: string; src: string; title: string; date: string; href: string }[] {
  return dreams.flatMap((dream) => {
    const src = imagePath(dream);
    return src ? [{ id: dream.id, src, title: dream.title, date: dream.date, href: `/traum?id=${dream.id}` }] : [];
  });
}

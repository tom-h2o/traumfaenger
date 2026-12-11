import { Sky } from "@/components/Sky";
import { WeekReview } from "./WeekReview";

export const metadata = { title: "Wochenrückblick · Traumfänger" };

export default function Page() {
  return (
    <>
      <Sky />
      <WeekReview />
    </>
  );
}

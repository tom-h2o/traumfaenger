import { Sky } from "@/components/Sky";
import { Morning } from "./Morning";

export const metadata = { title: "Morgen · Traumfänger" };

export default function Page() {
  return (
    <>
      <Sky mode="morgen" />
      <Morning />
    </>
  );
}

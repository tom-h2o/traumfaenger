import { Sky } from "@/components/Sky";
import { SignIn } from "./SignIn";

export const metadata = { title: "Anmelden · Traumfänger" };

export default function Page() {
  return (
    <>
      <Sky />
      <SignIn />
    </>
  );
}

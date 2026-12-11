import { Sky } from "@/components/Sky";
import { DeviceTest } from "./DeviceTest";

export const metadata = { title: "Gerätetest · Traumfänger" };

export default function Page() {
  return (
    <>
      <Sky />
      <DeviceTest />
    </>
  );
}

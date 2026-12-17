import { SiteNav, SiteFooter } from "./components/ui/Shell";
import HomeArena from "./HomeArena";
import config from "@/config/tapeout.json";

/* The front door: a specimen plate of a fly whose brain is a chip, the
   expedition, the live brain pilot, the strains, the chip itself, three doors.
   Every chain fact on the page comes from config/tapeout.json. */
export const dynamic = "force-dynamic";

export default function Page() {
  return (
    <main>
      <SiteNav here="/" />
      <HomeArena
        facts={{
          chainId: Number(config.chainId),
          circuitId: Number(config.circuitId),
          processor: String(config.processor),
          txHash: String(config.txHash),
          tapedOutAt: String(config.tapedOutAt),
          bytesSha256: String(config.bytesSha256),
        }}
      />
      <SiteFooter />
    </main>
  );
}

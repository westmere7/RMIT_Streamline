"use client";

import { Download, Loader2, QrCode } from "lucide-react";
import QRCode from "qrcode";
import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SimpleTooltip } from "@/components/ui/tooltip";

/** Dark on white whatever the theme: a QR code in light-on-dark does not scan everywhere. */
const COLORS = { dark: "#0b1033", light: "#ffffff" };

/**
 * A small QR button for a link, opening a pop-up with the code to scan or download as a
 * PNG for a poster or a slide. The code is made in the browser from the link
 * itself, so it is always the link as it is now.
 */
export function LinkQr({ url, label, fileName, testId }: { url: string; label: string; fileName: string; testId?: string }) {
  const [open, setOpen] = React.useState(false);
  const [svg, setSvg] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    let live = true;
    QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: COLORS })
      .then((made) => live && setSvg(made))
      .catch(() => live && setSvg(null));
    return () => {
      live = false;
    };
  }, [open, url]);

  const download = async () => {
    setBusy(true);
    try {
      const data = await QRCode.toDataURL(url, { width: 1024, margin: 2, errorCorrectionLevel: "M", color: COLORS });
      const a = document.createElement("a");
      a.href = data;
      a.download = `${fileName}.png`;
      a.click();
    } catch {
      toast.error("Could not make the QR code");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <SimpleTooltip label="QR code">
        <Button variant="outline" size="icon-sm" aria-label={`QR code for the ${label}`} onClick={() => setOpen(true)} data-testid={testId}>
          <QrCode />
        </Button>
      </SimpleTooltip>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="md" data-testid={testId ? `${testId}-dialog` : undefined}>
          <DialogHeader>
            <DialogTitle>QR code</DialogTitle>
            <DialogDescription>Scan to open the {label}.</DialogDescription>
          </DialogHeader>
          <div className="mx-auto flex aspect-square w-full max-w-[22.5rem] items-center justify-center overflow-hidden rounded-xl bg-white p-3">
            {svg ? (
              // The library's own SVG markup, made from the link: nothing from a visitor goes into it.
              <div className="size-full [&_svg]:size-full" role="img" aria-label={`QR code for ${url}`} dangerouslySetInnerHTML={{ __html: svg }} data-testid={testId ? `${testId}-image` : undefined} />
            ) : (
              <Loader2 className="size-5 animate-spin text-slate-400" />
            )}
          </div>
          <p className="truncate text-center text-xs text-muted-foreground" title={url}>
            {url}
          </p>
          <DialogFooter>
            <Button onClick={() => void download()} disabled={busy} data-testid={testId ? `${testId}-download` : undefined}>
              {busy ? <Loader2 className="animate-spin" /> : <Download />} Download PNG
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

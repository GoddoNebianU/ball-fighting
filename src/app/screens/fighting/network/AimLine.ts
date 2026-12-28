import { Graphics } from "pixi.js";
import { INK, PAPER, RED_DEEP } from "../../../ui/theme";
import type { AimGuide } from "./aimGuide";

export class AimLine extends Graphics {
  private lastKey = "";
  drawGuide(guide: AimGuide | null): void {
    const g = this;
    const dx = guide ? guide.x1 - guide.x0 : 0;
    const dy = guide ? guide.y1 - guide.y0 : 0;
    const length = Math.hypot(dx, dy);

    if (!guide || (!guide.blast && length < 12)) {
      if (this.lastKey !== "") {
        this.lastKey = "";
        g.clear();
      }
      return;
    }

    const key = `${guide.locked},${guide.spread},${guide.blast},${guide.color},${guide.arc},${guide.blasts.map((p) => Math.round(p.x) + "/" + Math.round(p.y))},${Math.round(guide.x0)},${Math.round(guide.y0)},${Math.round(guide.x1)},${Math.round(guide.y1)}`;
    if (key === this.lastKey) return;
    this.lastKey = key;

    g.clear();
    const ux = dx / (length || 1);
    const uy = dy / (length || 1);
    const start = Math.min(24, length * 0.4);
    const dashes = Math.min(30, Math.max(5, Math.floor((length - start) / 15)));
    const step = (length - start) / dashes;
    const dash = Math.min(7, step * 0.5);

    if (guide.blast) {
      const count = Math.max(12, Math.ceil((length + guide.arc * 2) / 16));
      for (let i = 1; i < count; i++) {
        const t = i / count;
        g.circle(
          guide.x0 + dx * t,
          guide.y0 + dy * t - 4 * guide.arc * t * (1 - t),
          2.5,
        )
          .fill({ color: PAPER, alpha: 0.96 })
          .stroke({ color: INK, width: 1, alpha: 0.65 });
      }
    } else
      for (let i = 0; i < dashes; i += 1) {
        const from = start + i * step;
        const to = from + dash;
        g.moveTo(guide.x0 + ux * from, guide.y0 + uy * from)
          .lineTo(guide.x0 + ux * to, guide.y0 + uy * to)
          .stroke({
            width: 2,
            color: RED_DEEP,
            alpha: 0.55 - (i / dashes) * 0.25,
          });
      }

    if (guide.locked) {
      g.circle(guide.x1, guide.y1, 13).stroke({
        width: 5,
        color: 0x593147,
        alpha: 0.8,
      });
      g.circle(guide.x1, guide.y1, 13).stroke({ width: 2.5, color: 0xffec78 });
    }
    if (guide.spread > 0) {
      const r = length * Math.tan((guide.spread * Math.PI) / 180);
      if (r > 3)
        g.poly([
          guide.x0,
          guide.y0,
          guide.x1 - uy * r,
          guide.y1 + ux * r,
          guide.x1 + uy * r,
          guide.y1 - ux * r,
        ]).fill({ color: 0xffdf92, alpha: 0.085 });
    }
    if (guide.blast) {
      const r = guide.blast;
      for (const center of guide.blasts) {
        g.ellipse(center.x, center.y, r, r * 0.8)
          .fill({ color: guide.color, alpha: 0.12 })
          .stroke({ color: 0xdffaff, width: 2.5, alpha: 0.88 });
      }
    }
    g.circle(guide.x1, guide.y1, 4)
      .fill({ color: PAPER })
      .stroke({ width: 2, color: RED_DEEP, alpha: 0.8 });
  }
}

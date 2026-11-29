import type { ReactNode } from "react";

/**
 * デモモードだけに出す操作の枠。サイトのほかの場所では使わない色と、斜めの縞の帯で、
 * 本来の画面ではなく「試すための操作」であることが分かるようにする。各ページの一番上に置く。
 */
export default function DemoPanel({ children, note }: { children: ReactNode; note?: ReactNode }) {
  return (
    <section aria-label="デモ用の操作" className="overflow-hidden rounded-xl border-2 border-dashed border-demo-line bg-demo text-demo-ink">
      <div
        className="flex items-center gap-2 px-4 py-1.5 text-xs font-bold text-white"
        style={{ backgroundImage: "repeating-linear-gradient(135deg, var(--demo-line) 0 12px, var(--demo-ink) 12px 24px)" }}
      >
        <span className="rounded bg-white px-1.5 py-0.5 tracking-widest text-demo-ink">DEMO</span>
        デモ用の操作（実際の施設では表示されません）
      </div>
      <div className="space-y-2 p-4">
        {note && <p className="text-xs">{note}</p>}
        <div className="flex flex-wrap gap-2">{children}</div>
      </div>
    </section>
  );
}

/** デモ用の操作のボタン（枠と同じ色） */
export const demoButtonClass = "rounded-lg border-2 border-demo-line bg-surface px-4 py-2 text-sm font-bold text-demo-ink hover:bg-demo-line hover:text-white";
export const demoPrimaryButtonClass = "rounded-lg border-2 border-demo-line bg-demo-line px-4 py-2 text-sm font-bold text-white hover:opacity-90";

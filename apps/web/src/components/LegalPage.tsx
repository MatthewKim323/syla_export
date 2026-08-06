import Link from "next/link";
import { Sparkles } from "lucide-react";

export function LegalSection({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-9">
      <h2 className="text-[19px] font-medium text-ink">{title}</h2>
      <div className="mt-2.5 space-y-3 text-[14.5px] leading-relaxed text-ink-soft">
        {children}
      </div>
    </section>
  );
}

export function LegalPage({
  updated,
  title,
  intro,
  children,
}: {
  updated: string;
  title: string;
  intro: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-dvh">
      <main className="mx-auto max-w-2xl px-6 pb-24 pt-12">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="grid h-8 w-8 place-items-center rounded-xl bg-accent text-on-accent">
            <Sparkles size={16} />
          </span>
          <span className="text-[17px] font-semibold">Syla</span>
        </Link>
        <div className="label-mono mb-3 mt-8">Effective {updated}</div>
        <h1 className="text-[34px] font-medium leading-tight">{title}</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-ink-soft">{intro}</p>
        {children}
      </main>
    </div>
  );
}

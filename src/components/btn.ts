// Button looks, shared by <a> and <button>. Size and variant are composed here (no class conflicts).
type Variant = "plain" | "primary" | "ghost";
const common =
  "inline-flex items-center justify-center gap-2 font-semibold whitespace-nowrap select-none transition-[transform,background-color] duration-160 ease-out active:scale-97 [&>svg]:size-[18px]";
const sizes = {
  md: "min-h-11 rounded-xl px-4 text-[15px]",
  sm: "min-h-10 rounded-[10px] px-3 text-sm",
};
const variants: Record<Variant, string> = {
  plain: "bg-surface-2 text-ink hover:bg-[color-mix(in_srgb,var(--surface-2)_80%,var(--ink)_6%)]",
  primary: "bg-accent text-accent-ink hover:bg-[color-mix(in_srgb,var(--accent)_90%,var(--ink)_10%)]",
  ghost: "bg-transparent shadow-[inset_0_0_0_1px_var(--line-strong)] hover:bg-surface-2",
};
export function btn(variant: Variant = "plain", size: keyof typeof sizes = "md"): string {
  return `${common} ${sizes[size]} ${variants[variant]}`;
}

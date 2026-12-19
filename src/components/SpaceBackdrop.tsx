export function SpaceBackdrop() {
  return (
    <div
      className="fixed inset-0 -z-10 overflow-hidden pointer-events-none select-none bg-[#04070E]"
      aria-hidden="true"
    >
      <div className="space-dot-grid absolute inset-0 opacity-75" />
      <div className="space-nebula-a absolute -top-40 -left-24 h-[520px] w-[520px] rounded-full transition-colors duration-700" />
      <div className="space-nebula-b absolute top-1/4 -right-32 h-[540px] w-[540px] rounded-full transition-colors duration-700" />
      <div className="orbital-stage absolute -top-28 right-[-8%] h-[620px] w-[620px] opacity-45">
        <div className="orbital-ring orbital-ring-outer" />
        <div className="orbital-ring orbital-ring-mid" />
        <div className="orbital-ring orbital-ring-inner" />
      </div>
    </div>
  );
}

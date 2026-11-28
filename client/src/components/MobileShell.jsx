export default function MobileShell({ children, className = '', wide = false }) {
  const widthClass = wide ? 'max-w-[430px] md:max-w-[780px]' : 'max-w-[430px] md:max-w-[500px]';
  return (
    <div className="min-h-screen w-full bg-[#F7F8F4] sm:bg-[#EBEDE6] md:bg-[#F7F8F4] md:flex md:items-center md:justify-center md:py-8 md:px-4">
      <div
        className={`relative w-full ${widthClass} min-h-screen md:min-h-0 mx-auto bg-[#F7F8F4] md:bg-[#FFFFFF] text-[#111827] sm:shadow-sm sm:border-x md:border md:border-[#E5E7EB] md:rounded-2xl flex flex-col ${className}`}
      >
        {children}
      </div>
    </div>
  );
}

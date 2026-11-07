import Image from "next/image";

type KorusWordmarkProps = {
  className?: string;
  priority?: boolean;
};

export function KorusWordmark({ className, priority = false }: KorusWordmarkProps) {
  return (
    <Image
      alt="Korus"
      className={className}
      height={500}
      priority={priority}
      src="/assets/brand/korus-extenso.svg"
      width={1500}
    />
  );
}

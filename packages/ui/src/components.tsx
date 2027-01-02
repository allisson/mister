import {
  type ComponentProps,
  type InputHTMLAttributes,
  type ReactNode,
  useEffect,
  useId,
  useRef,
} from "react";
import { clubCode, textOn } from "./club-colors";

const paths = {
  home: "M4 11 12 4l8 7v9h-5v-6H9v6H4z",
  squad:
    "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2 20c0-4 3-6 7-6s7 2 7 6M16 4.5a3.5 3.5 0 0 1 0 6M18 14.5c2.5.8 4 2.7 4 5.5",
  tactics:
    "M4 3h16v18H4zM4 12h16M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5ZM9 3v3h6V3M9 21v-3h6v3",
  calendar: "M4 6h16v14H4zM4 10.5h16M8 3v5M16 3v5",
  more: "M4 7h16M4 12h16M4 17h16",
  market: "M4 8h14l-4-4M20 16H6l4 4",
  star: "M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z",
  document: "M6 3h9l4 4v14H6zM9 12h7M9 16h7",
  back: "M15 5l-7 7 7 7",
  next: "M9 5l7 7-7 7",
  up: "M6 15l6-6 6 6",
  down: "M6 9l6 6 6-6",
  search: "M11 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12ZM16 16l4 4",
  file: "M7 3h7l4 4v14H7zM14 3v5h4M12 12v6M9 15l3-3 3 3",
  check: "M5 12l5 5 9-10",
  message: "M3 6h18v13H3zM3 7l9 7 9-7",
  holiday:
    "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M19 5l-1.5 1.5M6.5 17.5 5 19",
  close: "M6 6l12 12M18 6 6 18",
  pause: "M8 5v14M16 5v14",
  play: "M7 4.5v15l12-7.5z",
  again: "M4 12a8 8 0 1 0 2.5-5.8M4 4v4.5h4.5",
  topCamera: "M3 5h18v14H3zM12 5v14M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z",
  sideCamera: "M3 8h12v9H3zM15 11l6-3v9l-6-3",
  options: "M4 7h10M18 7h2M4 17h2M10 17h10M16 4.5v5M8 14.5v5",
  fullScreen: "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5",
  list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  swap: "M7 4v14M3 14l4 4 4-4M17 20V6M13 10l4-4 4 4",
  cup: "M7 4h10v5a5 5 0 0 1-10 0zM7 5H4v2a3 3 0 0 0 3 3M17 5h3v2a3 3 0 0 1-3 3M12 14v4M8 20h8M10 18h4",
  warning: "M12 4 2.5 20h19zM12 10v5M12 17.5h.01",
  grip: "M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01",
  trash: "M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13",
};
export type IconName = keyof typeof paths;

/** Always decorative: the control or text beside it carries the meaning. */
export function Icon({ name, className = "size-5" }: { name: IconName; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={`shrink-0 fill-none stroke-current stroke-2 [stroke-linecap:round] [stroke-linejoin:round] ${className}`}
    >
      <path d={paths[name]} />
    </svg>
  );
}

const buttonColors = {
  main: "bg-accent text-on-accent",
  line: "border border-line bg-surface text-ink",
  danger: "bg-danger text-on-danger",
  text: "text-accent",
};

/** For links and file pickers that must look like a button. */
export function buttonClass(look: keyof typeof buttonColors = "main", size: "md" | "sm" = "md") {
  const shape = size === "md" ? "min-h-12 px-4" : "min-h-11 px-3 text-sm";
  return `inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg text-center font-bold disabled:cursor-default disabled:opacity-50 ${shape} ${buttonColors[look]}`;
}

export function Button({
  look,
  size,
  className = "",
  ...props
}: ComponentProps<"button"> & {
  look?: keyof typeof buttonColors;
  size?: "md" | "sm";
}) {
  return <button type="button" className={`${buttonClass(look, size)} ${className}`} {...props} />;
}

const iconButtonColors = {
  line: "border border-line bg-surface",
  main: "bg-accent text-on-accent",
  plain: "",
};

export function IconButton({
  icon,
  label,
  look = "line",
  ...props
}: ComponentProps<"button"> & {
  icon: IconName;
  label: string;
  look?: keyof typeof iconButtonColors;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      className={`flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-lg disabled:cursor-default disabled:border-soft disabled:text-line ${iconButtonColors[look]}`}
      {...props}
    >
      <Icon name={icon} />
    </button>
  );
}

/** A button that opens the file picker of the device. */
export function FileButton({
  look,
  children,
  onFile,
}: {
  look?: keyof typeof buttonColors;
  children: ReactNode;
  onFile: (file: File) => void;
}) {
  return (
    <label
      className={`${buttonClass(look)} has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent`}
    >
      {children}
      <input
        type="file"
        className="sr-only"
        onChange={({ target }) => {
          const file = target.files?.[0];
          // Choosing the same file again must work, after the user corrects it.
          target.value = "";
          if (file) onFile(file);
        }}
      />
    </label>
  );
}

const field = "min-h-12 w-full rounded-lg border border-line bg-surface px-3 text-base";

export function TextField({
  label,
  hint,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      <input id={id} className={field} aria-describedby={hint && `${id}-hint`} {...props} />
      {hint && (
        <p id={`${id}-hint`} className="text-sm text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

/** A native list of options. The label is only for screen readers. */
export function SelectField({
  label,
  className = "",
  ...props
}: ComponentProps<"select"> & { label: string }) {
  return (
    <select
      aria-label={label}
      className={`min-h-11 min-w-0 rounded-lg border border-line bg-surface px-2.5 text-base font-semibold text-ink ${className}`}
      {...props}
    />
  );
}

export function SearchField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="relative">
      <Icon name="search" className="absolute top-3.5 left-3 size-5 text-muted" />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={({ target }) => onChange(target.value)}
        className={`${field} pl-10 placeholder:text-muted`}
      />
    </div>
  );
}

export function Panel({
  children,
  className = "px-4",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={`rounded-xl border border-soft bg-surface ${className}`}>{children}</div>;
}

/** Rows of one panel, with a line between them. */
export function List({ children }: { children: ReactNode }) {
  return (
    <ul className="divide-y divide-soft rounded-xl border border-soft bg-surface px-4">
      {children}
    </ul>
  );
}

/** Pairs of name and value. */
export function Facts({ items }: { items: readonly (readonly [string, ReactNode])[] }) {
  return (
    <dl className="divide-y divide-soft rounded-xl border border-soft bg-surface px-4">
      {items.map(([name, value]) => (
        <div key={name} className="flex items-baseline justify-between gap-3 py-2.5">
          <dt className="text-muted">{name}</dt>
          <dd className="text-right font-semibold">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const bannerColors = {
  info: "bg-info",
  warning: "bg-warning",
  danger: "bg-alert",
};

/** A message across the top of the screen, in a single row when it is only a title. */
export function Banner({
  look,
  title,
  children,
  actions,
}: {
  look: keyof typeof bannerColors;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div
      role="status"
      className={`flex px-4 md:px-8 ${children ? "flex-col gap-1 py-3.5" : "items-center justify-between gap-3 py-2"} ${bannerColors[look]}`}
    >
      <p className="font-bold">{title}</p>
      {children && <p>{children}</p>}
      {actions && (
        <div className={`flex flex-wrap gap-2 ${children ? "mt-2" : "shrink-0"}`}>{actions}</div>
      )}
    </div>
  );
}

/** Blocks the rest of the screen until the user answers. Escape is the same as `onClose`. */
export function Dialog({
  title,
  children,
  footer,
  onClose,
}: {
  title: string;
  children: ReactNode;
  /** Buttons that stay in view while a long content scrolls. */
  footer?: ReactNode;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="m-auto mb-4 w-[min(100%-2rem,28rem)] rounded-2xl bg-surface p-5 text-ink backdrop:bg-black/60 md:mb-auto"
    >
      <div className="flex flex-col gap-3.5">
        <h2 id={id} className="text-xl font-bold">
          {title}
        </h2>
        {children}
        {footer && (
          <div className="sticky -bottom-5 -mx-5 -mb-5 flex gap-2.5 border-t border-soft bg-surface px-5 pt-3 pb-5 *:flex-1">
            {footer}
          </div>
        )}
      </div>
    </dialog>
  );
}

export interface ClubLook {
  name: string;
  primaryColor: string;
  secondaryColor: string;
}

/** The pack's badge or a shield in the club's colors. Always shown next to the club's name. */
export function Crest({
  club,
  image,
  className = "h-10",
}: {
  club: ClubLook;
  image?: string | undefined;
  className?: string;
}) {
  if (image) {
    return (
      <img src={image} alt="" className={`aspect-square shrink-0 object-contain ${className}`} />
    );
  }
  const shield = "M3 3h42v27c0 12-9 19-21 24C12 49 3 42 3 30z";
  return (
    <svg aria-hidden="true" viewBox="0 0 48 56" className={`shrink-0 ${className}`}>
      <path d={shield} fill={club.primaryColor} />
      <path d="M3 3h42v11H3z" fill={club.secondaryColor} />
      <path d={shield} className="fill-none stroke-line stroke-2" />
      <text
        x="24"
        y="33"
        textAnchor="middle"
        fontSize="14"
        fontWeight="800"
        fill={textOn(club.primaryColor)}
      >
        {clubCode(club.name)}
      </text>
    </svg>
  );
}

/** The pack's photo or the person's initials. Always shown next to the person's name. */
export function Avatar({
  name,
  color = "#4a5a73",
  image,
  className = "size-9 text-sm",
}: {
  name: string;
  color?: string | undefined;
  image?: string | undefined;
  className?: string;
}) {
  const shape = `shrink-0 rounded-full ${className}`;
  if (image) return <img src={image} alt="" className={`object-cover ${shape}`} />;
  const words = name.split(/\s+/);
  const initials = [words[0], words.length > 1 ? words.at(-1) : ""].map(
    (word) => [...(word ?? "")][0],
  );
  return (
    <span
      aria-hidden="true"
      className={`flex items-center justify-center font-bold ${shape}`}
      style={{ background: color, color: textOn(color) }}
    >
      {initials.join("").toLocaleUpperCase("pt-BR")}
    </span>
  );
}

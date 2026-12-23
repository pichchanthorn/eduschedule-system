import type { ReactNode } from "react";

// The large pictures on the dashboard's figures, drawn for EduSchedule. One colour each (the tile's), in a strong and a soft tone, so
// they stay clear at every size. Decoration: the figure's name is always beside them.

function Pictogram({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 96 96" fill="currentColor" aria-hidden="true" className="size-full">
      {children}
    </svg>
  );
}

/** Eyes and a smile, centred on (x, y). */
function Face({ x, y }: { x: number; y: number }) {
  return (
    <>
      <circle cx={x - 6} cy={y} r="2" />
      <circle cx={x + 6} cy={y} r="2" />
      <path d={`M${x - 5} ${y + 7}c3 3.5 7 3.5 10 0`} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    </>
  );
}

/** A student in a graduation cap. */
export function StudentPictogram() {
  return (
    <Pictogram>
      <path d="M8 96c0-19 15-29 40-29s40 10 40 29Z" />
      <path d="M39 58h18v10c0 6-9 13-9 13s-9-7-9-13Z" fill="#fff" opacity="0.7" />
      <path d="M30 34h36v11c0 12-8 20-18 20s-18-8-18-20Z" fill="#fff" />
      <Face x={48} y={47} />
      <path d="M28 26h40v14c-12-5-28-5-40 0Z" />
      <path d="M48 4 90 21 48 38 6 21Z" />
      <path d="M82 23h4v18h-4Z" />
      <circle cx="84" cy="45" r="5" />
    </Pictogram>
  );
}

/** An instructor in a jacket and tie, in front of a board. */
export function InstructorPictogram() {
  return (
    <Pictogram>
      <path d="M38 6h50a6 6 0 0 1 6 6v40a6 6 0 0 1-6 6H38a6 6 0 0 1-6-6V12a6 6 0 0 1 6-6Z" opacity="0.3" />
      <path d="M63 18h22v4.5H63Zm0 11h22v4.5H63Zm6 11h16v4.5H69Z" opacity="0.75" />
      <path d="M2 96V83c0-14 10-24 24-26h24c14 2 24 12 24 26v13Z" />
      <path d="M25 57h26L38 84Z" fill="#fff" />
      <path d="m34 61 4-3 4 3-2 5 3 13-5 8-5-8 3-13Z" />
      <circle cx="38" cy="36" r="17" fill="#fff" />
      <Face x={38} y={38} />
      <path d="M20 38c-2-14 6-23 18-23s20 9 18 23c-3-2-5-5-6-9-7 2-17 2-23-1-1 5-3 8-7 10Z" />
    </Pictogram>
  );
}

/** An open book with a bookmark. */
export function CoursePictogram() {
  return (
    <Pictogram>
      <path opacity="0.35" d="M4 24c0-3 2-5 5-5h78c3 0 5 2 5 5v56c0 3-2 5-5 5H9c-3 0-5-2-5-5Z" />
      <path d="M46 22c-9-7-22-9-34-8v58c12-1 25 1 34 8Z" />
      <path d="M50 22c9-7 22-9 34-8v58c-12-1-25 1-34 8Z" />
      <path d="M20 28c7 0 13 1 18 4v5c-5-3-11-4-18-4Zm0 13c7 0 13 1 18 4v5c-5-3-11-4-18-4Zm0 13c7 0 13 1 18 4v5c-5-3-11-4-18-4Z" fill="#fff" opacity="0.85" />
      <path d="M62 15.5l12-1.5v26l-6-5-6 6Z" fill="#fff" opacity="0.85" />
    </Pictogram>
  );
}

/** A class: a board with students in front of it. */
export function SectionPictogram() {
  return (
    <Pictogram>
      <path d="M12 8h72a6 6 0 0 1 6 6v40a6 6 0 0 1-6 6H12a6 6 0 0 1-6-6V14a6 6 0 0 1 6-6Z" opacity="0.35" />
      <path d="M20 20h34v5H20Zm0 11h22v5H20Z" />
      <circle cx="20" cy="62" r="10" />
      <circle cx="76" cy="62" r="10" />
      <path d="M2 96c0-13 7-21 18-21s18 8 18 21Zm56 0c0-13 7-21 18-21s18 8 18 21Z" />
      <circle cx="48" cy="56" r="13" stroke="#fff" strokeWidth="3" />
      <path d="M24 97c0-16 9-26 24-26s24 10 24 26Z" stroke="#fff" strokeWidth="3" />
    </Pictogram>
  );
}

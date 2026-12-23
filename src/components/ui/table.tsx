import * as React from "react";
import { cn } from "@/lib/utils";

// Below 768px a table with several columns cannot fit a phone. With `stackOnMobile` each row becomes a small card: the header
// row is kept for screen readers only, and every cell shows its column name (the cell's `label`) beside its value; `labelsAbove` puts
// it above instead, for a table that lays its cells out side by side. The label floats in the cell's own padding, so whatever the
// cell holds keeps its layout. Literal class names, so Tailwind finds them.
const STACK_ON_MOBILE = [
  "max-md:block",
  "max-md:[&_thead]:sr-only",
  "max-md:[&_tbody]:block",
  "max-md:[&_tr]:block max-md:[&_tr]:border-b max-md:[&_tr]:px-3 max-md:[&_tr]:py-3",
  "max-md:[&_td]:block max-md:[&_td]:px-0 max-md:[&_td]:py-1",
  "max-md:[&_td[data-label]]:before:text-xs max-md:[&_td[data-label]]:before:font-medium max-md:[&_td[data-label]]:before:text-muted-foreground max-md:[&_td[data-label]]:before:content-[attr(data-label)]",
].join(" ");
const LABEL_ABOVE = "max-md:[&_td[data-label]]:before:mb-0.5 max-md:[&_td[data-label]]:before:block";
const LABEL_BESIDE = [
  "max-md:[&_td[data-label]]:flow-root max-md:[&_td[data-label]]:ps-28",
  "max-md:[&_td[data-label]]:before:float-start max-md:[&_td[data-label]]:before:-ms-28 max-md:[&_td[data-label]]:before:w-26 max-md:[&_td[data-label]]:before:leading-5",
].join(" ");

// The wrapper scrolls sideways on narrow screens instead of breaking the page layout.
function Table({ className, stackOnMobile = false, labelsAbove = false, ...props }: React.ComponentProps<"table"> & { stackOnMobile?: boolean; labelsAbove?: boolean }) {
  return (
    <div data-slot="table-container" className="relative w-full overflow-x-auto rounded-lg border bg-card">
      <table data-slot="table" data-stacked={stackOnMobile || undefined} className={cn("w-full caption-bottom text-sm", stackOnMobile && [STACK_ON_MOBILE, labelsAbove ? LABEL_ABOVE : LABEL_BESIDE], className)} {...props} />
    </div>
  );
}

function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
  return <thead data-slot="table-header" className={cn("bg-secondary [&_tr]:border-b", className)} {...props} />;
}

function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return <tbody data-slot="table-body" className={cn("[&_tr:last-child]:border-0", className)} {...props} />;
}

function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
  return <tr data-slot="table-row" className={cn("border-b transition-colors hover:bg-muted/50", className)} {...props} />;
}

// Header cells describe their column by default, which is what screen readers need in a data table.
function TableHead({ className, scope = "col", ...props }: React.ComponentProps<"th">) {
  return (
    <th
      data-slot="table-head"
      scope={scope}
      className={cn("h-11 px-3 text-start align-middle font-medium whitespace-nowrap text-secondary-foreground", className)}
      {...props}
    />
  );
}

/** `label` is the column's name, shown with the value when the table is stacked on a phone (see `stackOnMobile`). */
function TableCell({ className, label, ...props }: React.ComponentProps<"td"> & { label?: string }) {
  return <td data-slot="table-cell" data-label={label} className={cn("px-3 py-3 align-middle", className)} {...props} />;
}

function TableCaption({ className, ...props }: React.ComponentProps<"caption">) {
  return <caption data-slot="table-caption" className={cn("mt-3 text-sm text-muted-foreground", className)} {...props} />;
}

export { Table, TableHeader, TableBody, TableRow, TableHead, TableCell, TableCaption };

import { Fragment } from "react";
import { ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";

export interface BreadcrumbSegment {
  label: string;
  to?: string;
  onClick?: () => void;
}

interface BreadcrumbsProps {
  items: BreadcrumbSegment[];
}

export function Breadcrumbs({ items }: BreadcrumbsProps) {
  if (items.length === 0) {
    return null;
  }

  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-400">
        {items.map((item, index) => {
          const isLast = index === items.length - 1;
          return (
            <Fragment key={`${item.label}-${index}`}>
              {index > 0 ? (
                <li aria-hidden="true" className="text-zinc-600">
                  <ChevronRight className="h-3.5 w-3.5" />
                </li>
              ) : null}
              <li className="min-w-0 max-w-full">
                {item.to && !isLast ? (
                  <Link
                    to={item.to}
                    className="inline-block max-w-[220px] truncate rounded px-1 py-0.5 font-medium text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-100 sm:max-w-xs"
                    title={item.label}
                  >
                    {item.label}
                  </Link>
                ) : item.onClick && !isLast ? (
                  <button
                    type="button"
                    onClick={item.onClick}
                    className="inline-block max-w-[220px] truncate rounded px-1 py-0.5 font-medium text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-100 sm:max-w-xs"
                    title={item.label}
                  >
                    {item.label}
                  </button>
                ) : (
                  <span
                    className={`inline-block max-w-[260px] truncate px-1 py-0.5 sm:max-w-md ${
                      isLast
                        ? "font-semibold text-zinc-200"
                        : "font-medium text-zinc-400"
                    }`}
                    aria-current={isLast ? "page" : undefined}
                    title={item.label}
                  >
                    {item.label}
                  </span>
                )}
              </li>
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}

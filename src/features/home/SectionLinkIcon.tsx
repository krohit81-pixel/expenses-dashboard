"use client";

import { ListChecks, LoaderCircle, Mail } from "lucide-react";
import { useLinkStatus } from "next/link";

export function SectionLinkIcon({
  section,
}: {
  section: "priorities" | "school";
}) {
  const { pending } = useLinkStatus();
  const Icon = section === "priorities" ? ListChecks : Mail;
  return (
    <span className="flex size-[17px] shrink-0 items-center justify-center">
      {pending ? (
        <>
          <LoaderCircle
            size={17}
            aria-hidden="true"
            className="animate-spin motion-reduce:animate-none"
          />
          <span className="sr-only" role="status">
            Loading section
          </span>
        </>
      ) : (
        <Icon size={17} aria-hidden="true" />
      )}
    </span>
  );
}

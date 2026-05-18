"use client";

import { Fragment } from "react";
import type { SlideEntry } from "@/lib/types";
import SlideEntryForm from "./SlideEntryForm";

interface SlideEntryListProps {
  entries: SlideEntry[];
  onTextChange: (id: string, text: string) => void;
  onImageChange: (id: string, file: File | null) => void;
  onRemove: (id: string) => void;
  onAdd: () => void;
  onInsertAfter: (id: string) => void;
}

export default function SlideEntryList({
  entries,
  onTextChange,
  onImageChange,
  onRemove,
  onAdd,
  onInsertAfter,
}: SlideEntryListProps) {
  return (
    <div className="space-y-4">
      <h2 className="text-xl font-bold">Slide Entries</h2>
      {entries.map((entry, index) => (
        <Fragment key={entry.id}>
          <SlideEntryForm
            entry={entry}
            index={index}
            canRemove={entries.length > 1}
            onTextChange={onTextChange}
            onImageChange={onImageChange}
            onRemove={onRemove}
          />
          {index < entries.length - 1 && (
            <div className="relative h-6 flex items-center justify-center">
              <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 border-t border-dashed border-gray-300" />
              <button
                onClick={() => onInsertAfter(entry.id)}
                aria-label={`Insert slide entry after ${index + 1}`}
                className="relative px-3 py-1 text-xs font-medium text-blue-600 bg-white border border-blue-300 rounded-full hover:bg-blue-50 hover:border-blue-400 transition-colors cursor-pointer shadow-sm"
              >
                + Insert slide here
              </button>
            </div>
          )}
        </Fragment>
      ))}
      <button
        onClick={onAdd}
        className="w-full py-3 border-2 border-dashed border-gray-300 rounded-lg text-gray-500 hover:border-gray-400 hover:text-gray-600 transition-colors font-medium cursor-pointer"
      >
        + Add Slide Entry
      </button>
    </div>
  );
}

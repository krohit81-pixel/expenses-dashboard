import { percentage } from "./model";
import type { StudentLibrary } from "./records";

export function progress(library: StudentLibrary) {
  const available = new Set(
    library.documents
      .filter((doc) => doc.kind === "QP")
      .map((doc) => doc.paper_id),
  );
  const completed = new Set(
    library.attempts
      .filter((attempt) => attempt.status !== "in_progress")
      .map((attempt) => attempt.paper_id),
  );
  const inProgress = new Set(
    library.attempts
      .filter((attempt) => attempt.status === "in_progress")
      .map((attempt) => attempt.paper_id),
  );
  const scored = library.attempts.flatMap((attempt) =>
    attempt.score !== null && attempt.maximum_marks !== null
      ? [
          {
            ...attempt,
            percent: percentage(attempt.score, attempt.maximum_marks),
          },
        ]
      : [],
  );
  return { available, completed, inProgress, scored };
}

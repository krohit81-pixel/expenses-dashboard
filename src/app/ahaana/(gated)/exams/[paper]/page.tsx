import { PaperDetail } from "@/features/exams/Library";
export default async function ExamPaperPage({
  params,
}: {
  params: Promise<{ paper: string }>;
}) {
  return <PaperDetail id={(await params).paper} />;
}

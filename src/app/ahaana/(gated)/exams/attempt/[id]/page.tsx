import { AttemptDesk } from "@/features/exams/AttemptDesk";
export default async function ExamAttemptPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return <AttemptDesk id={(await params).id} />;
}

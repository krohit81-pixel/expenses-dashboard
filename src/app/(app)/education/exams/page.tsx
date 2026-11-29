import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ACCESS_COOKIE_NAME, verifyAccessToken } from "@/lib/access-gate";
import { ParentLibrary } from "@/features/exams/ParentLibrary";
export default async function EducationAdminPage() {
  const session = (await cookies()).get(ACCESS_COOKIE_NAME)?.value;
  if (!verifyAccessToken(session)) redirect("/login?next=/education/exams");
  return <ParentLibrary />;
}

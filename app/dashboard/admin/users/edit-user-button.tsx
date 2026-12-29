"use client"

import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"

export function EditUserButton({ userId, userName }: { userId: string; userName?: string }) {
  const router = useRouter()
  return (
    <Button
      size="sm"
      variant="ghost"
      aria-label={userName ? `Edit ${userName}` : undefined}
      onClick={() => router.push(`/dashboard/admin/users/${userId}`)}
    >
      Edit
    </Button>
  )
}

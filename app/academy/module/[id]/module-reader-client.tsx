"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Progress } from "@/components/ui/progress"
import { ArrowLeft, Award, CheckCircle2, Clock, XCircle, BookOpen } from "lucide-react"
import { useToast } from "@/hooks/use-toast"
import { markModuleViewed, submitModuleQuiz, type LearnerModuleView, type QuizSubmitResult } from "@/app/actions/academy-learning"
import ReactMarkdown from "react-markdown"

// WAVE 159 round QZ (lane QE, ZD3 fix). The course authors write Markdown (lib/education/curriculum-author.ts renderModuleBody —
// headings, objective lists, "Key takeaways", a quoted script), and this reader printed it as text, marks and all ("## ", "**").
// A Markdown body is now rendered as Markdown; any other body keeps its own line breaks exactly as before. Stored bodies join
// their lines with single newlines, so each line is made its own block first (a list stays one list, a quote one quote) — a line
// is never merged into the paragraph above it. The title and summary the page already shows are not printed twice.
const looksLikeMarkdown = (b: string) => /^(#{1,6} |[-*] |\d+\. |> )/m.test(b) || /^\*\*[^*\n]+\*\*$/m.test(b)
function lessonMarkdown(body: string, title: string, summary: string | null): string {
  let b = body.replace(/\r\n/g, "\n").trim()
  if (b === `# ${title}` || b.startsWith(`# ${title}\n`)) b = b.slice(title.length + 2).trimStart()
  const lead = (summary ?? "").trim()
  if (lead && b.startsWith(lead)) b = b.slice(lead.length).trimStart()
  const kind = (l: string) => (l.trim() === "" ? "blank" : /^([-*]|\d+\.) /.test(l) ? "list" : /^> /.test(l) ? "quote" : "line")
  const out: string[] = []
  let prev = "blank"
  for (const line of b.split("\n")) {
    const k = kind(line)
    if (k !== "blank" && prev !== "blank" && !(k === prev && (k === "list" || k === "quote"))) out.push("")
    out.push(line)
    prev = k
  }
  return out.join("\n")
}
const LESSON_CLASSES = "space-y-3 text-sm leading-relaxed text-foreground [&>:first-child]:mt-0 [&_h1]:text-lg [&_h1]:font-semibold [&_h2]:mt-6 [&_h2]:text-base [&_h2]:font-semibold [&_h3]:mt-4 [&_h3]:font-semibold [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:space-y-1 [&_ol]:pl-5 [&_blockquote]:border-l-4 [&_blockquote]:border-vip-sand [&_blockquote]:pl-3 [&_blockquote]:italic [&_strong]:font-semibold [&_em]:text-muted-foreground [&_a]:underline"

/** The lesson as a learner reads it — and as the reviewer reads the draft on Learning Module Approvals, the same way. */
export function LessonBody({ body, title, summary }: { body: string; title: string; summary: string | null }) {
  return looksLikeMarkdown(body)
    ? <div className={LESSON_CLASSES}><ReactMarkdown>{lessonMarkdown(body, title, summary)}</ReactMarkdown></div>
    : <div className="prose prose-sm max-w-none whitespace-pre-wrap leading-relaxed">{body}</div>
}

export function ModuleReaderClient({ module: mod }: { module: LearnerModuleView }) {
  const { toast } = useToast()
  const [answers, setAnswers] = useState<Record<number, number>>({})
  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState<QuizSubmitResult | null>(null)
  const [certified, setCertified] = useState(mod.certified)

  // Record the view once on open (idempotent server-side).
  useEffect(() => {
    void markModuleViewed(mod.id)
  }, [mod.id])

  const allAnswered = mod.questionCount > 0 && Object.keys(answers).length === mod.questionCount

  async function handleSubmit() {
    setSubmitting(true)
    try {
      const r = await submitModuleQuiz(mod.id, answers)
      if (!r.ok) {
        toast({ title: r.alreadyPassed ? "Already passed" : "Could not submit", description: r.error, variant: r.alreadyPassed ? "default" : "destructive" })
        return
      }
      setResult(r)
      if (r.certIssued) setCertified(true)
      toast({
        title: r.passed ? "Passed — course complete" : "Not quite yet",
        description: r.passed
          ? `You scored ${r.score}%${r.certIssued ? " and earned your certificate." : "."}`
          : `You scored ${r.score}%; ${r.passingScore}% passes. The questions you missed are marked with a tip. ${r.attemptsLeftToday > 0 ? `You have ${r.attemptsLeftToday} more ${r.attemptsLeftToday === 1 ? "try" : "tries"} today.` : "Your next try opens tomorrow."}`,
        variant: r.passed ? "default" : "destructive",
      })
    } finally {
      setSubmitting(false)
    }
  }

  const correctness = (idx: number): "correct" | "wrong" | null => {
    if (!result) return null
    const pq = result.perQuestion.find((p) => p.index === idx)
    if (!pq) return null
    return pq.isCorrect ? "correct" : "wrong"
  }

  return (
    <div className="container mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6">
      <Link href="/academy" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Back to Academy
      </Link>

      <div className="space-y-2">
        <div className="flex items-center gap-2 flex-wrap">
          <h1 className="text-2xl font-bold">{mod.title}</h1>
          {mod.required && <Badge variant="secondary">Required</Badge>}
          {certified && (
            <Badge className="bg-emerald-100 text-emerald-700 border-emerald-200 gap-1">
              <Award className="h-3 w-3" /> Certified
            </Badge>
          )}
          {!certified && mod.status === "completed" && (
            <Badge className="bg-blue-100 text-blue-700 border-blue-200 gap-1">
              <CheckCircle2 className="h-3 w-3" /> Completed
            </Badge>
          )}
        </div>
        {mod.summary && <p className="text-muted-foreground">{mod.summary}</p>}
        {mod.estimatedMinutes != null && mod.estimatedMinutes > 0 && (
          <p className="flex items-center gap-1 text-sm text-muted-foreground">
            <Clock className="h-4 w-4" /> ~{mod.estimatedMinutes} min
          </p>
        )}
      </div>

      {/* Lesson body */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <BookOpen className="h-4 w-4" /> Lesson
          </CardTitle>
        </CardHeader>
        <CardContent>
          {mod.body ? (
            <LessonBody body={mod.body} title={mod.title} summary={mod.summary} />
          ) : (
            <p className="text-muted-foreground">No written lesson content for this module.</p>
          )}
        </CardContent>
      </Card>

      {mod.readiness === "not_completable" && (
        <Card>
          <CardContent className="pt-6 text-sm text-muted-foreground">
            This course needs a quiz to be completed, and its quiz isn&apos;t ready yet. Reading it won&apos;t mark it complete. It can be completed once its author adds the quiz questions.
          </CardContent>
        </Card>
      )}

      {/* Quiz */}
      {mod.questionCount > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Knowledge Check</CardTitle>
            <CardDescription>
              {mod.required
                ? `Pass with ${mod.passingScore}% to complete this course and earn your certificate.`
                : `Score ${mod.passingScore}% to complete this course.`}{" "}
              Reading the lesson doesn&apos;t complete it; passing the quiz does. Up to {mod.attemptsPerDay} tries a day.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {result && (
              <div className="rounded-lg border p-4 space-y-2">
                <div className="flex items-center gap-2">
                  {result.passed ? (
                    <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                  ) : (
                    <XCircle className="h-5 w-5 text-red-600" />
                  )}
                  <span className="font-semibold">
                    {result.correct}/{result.total} correct — {result.score}%
                  </span>
                </div>
                <Progress value={result.score} />
              </div>
            )}

            {mod.questions.map((question, idx) => {
              const state = correctness(idx)
              return (
                <div key={idx} className="space-y-2">
                  <p className="font-medium flex items-start gap-2">
                    <span className="text-muted-foreground">{idx + 1}.</span>
                    <span className="flex-1">{question.q}</span>
                    {state === "correct" && <CheckCircle2 className="h-4 w-4 text-emerald-600 mt-1" />}
                    {state === "wrong" && <XCircle className="h-4 w-4 text-red-600 mt-1" />}
                  </p>
                  <RadioGroup
                    value={answers[idx]?.toString() ?? ""}
                    onValueChange={(v) => setAnswers((a) => ({ ...a, [idx]: Number(v) }))}
                    disabled={submitting || (result?.passed ?? false)}
                  >
                    {question.choices.map((choice, cIdx) => (
                      <div key={cIdx} className="flex items-center gap-2">
                        <RadioGroupItem value={cIdx.toString()} id={`q${idx}-c${cIdx}`} />
                        <label htmlFor={`q${idx}-c${cIdx}`} className="text-sm cursor-pointer">
                          {choice}
                        </label>
                      </div>
                    ))}
                  </RadioGroup>
                  {(() => {
                    const tip = result?.perQuestion.find((p) => p.index === idx)?.coaching
                    return state === "wrong" && tip ? (
                      <p className="text-xs text-muted-foreground border-l-2 border-amber-400 pl-2">{tip}</p>
                    ) : null
                  })()}
                </div>
              )
            })}

            {!(result?.passed ?? false) && mod.status !== "completed" && (
              <Button onClick={handleSubmit} disabled={!allAnswered || submitting}>
                {submitting ? "Submitting…" : result ? "Retry Quiz" : "Submit Quiz"}
              </Button>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}

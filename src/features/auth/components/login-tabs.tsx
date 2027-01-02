import { Info, KeyRound } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SignInForm } from "./sign-in-form";
import { SignUpForm } from "./sign-up-form";

// Visual only. The sign-in page is the only place this component is used, and the sizes below are applied from
// here (not in the shared Input, Button or Label), so the other forms in the app keep their own look.
// Khmer has stacked marks, so line heights stay at 1.5 or more, and text wraps only at word boundaries.
const CARD = "student-card rounded-2xl border-border/60 py-6 sm:py-8";
const CARD_PADDING = "px-5 sm:px-8";
const FORM_LOOK =
  "[&_[data-slot=input]]:h-12 [&_[data-slot=input]]:rounded-xl " +
  "[&_[data-slot=label]]:leading-normal " +
  // The show/hide button sits inside the input's right edge: give it the same rounding, and draw its focus ring inside.
  "[&_[data-slot=input]+button]:rounded-xl [&_[data-slot=input]+button]:focus-visible:ring-inset " +
  "[&_button[type=submit]]:h-12 [&_button[type=submit]]:text-base [&_button[type=submit]]:shadow-sm";
// A quiet, compact notice: a soft tint instead of a bordered box, so it informs without outweighing the form.
const NOTICE = "rounded-xl border-transparent bg-secondary px-3 py-2.5 text-muted-foreground [&>svg]:text-primary";

/** The sign-in form on its own card. Used alone when public sign-up is closed, and then it says that only an administrator creates accounts. */
export async function SignInCard({ signUpOpen }: { signUpOpen: boolean }) {
  const ts = await getTranslations("signIn");

  return (
    <Card className={CARD}>
      <CardHeader className={CARD_PADDING}>
        <CardTitle className="leading-normal">
          <h2>{ts("title")}</h2>
        </CardTitle>
        <CardDescription className="leading-relaxed text-pretty">{ts(signUpOpen ? "description" : "descriptionSignInOnly")}</CardDescription>
      </CardHeader>
      <CardContent className={`space-y-5 ${CARD_PADDING} ${FORM_LOOK}`}>
        <SignInForm />
        {/* After the form, so a phone shows the fields first. There is no self-service reset: an administrator gives a new temporary password. */}
        <ul className="space-y-3 border-t border-border pt-5 text-sm leading-relaxed text-muted-foreground">
          <li className="flex items-start gap-3" data-testid="forgot-password">
            <KeyRound aria-hidden="true" className="mt-1 size-4 shrink-0 text-foreground" />
            <span className="min-w-0 text-pretty">
              <strong className="font-semibold text-foreground">{ts("forgotTitle")}</strong> {ts("forgotNote")}
            </span>
          </li>
          <li className="flex items-start gap-3">
            <Info aria-hidden="true" className="mt-1 size-4 shrink-0 text-foreground" />
            <span className="min-w-0 text-pretty">{ts(signUpOpen ? "bbuNote" : "accountNote")}</span>
          </li>
        </ul>
      </CardContent>
    </Card>
  );
}

export async function LoginTabs({ defaultTab }: { defaultTab: "signin" | "signup" }) {
  const t = await getTranslations("login");
  const tu = await getTranslations("signUp");

  return (
    <Tabs defaultValue={defaultTab} className="gap-5">
      <TabsList aria-label={t("pathsLabel")} className="rounded-xl p-1.5">
        <TabsTrigger value="signin" className="min-h-12 rounded-lg text-center leading-normal">
          {t("tabSignIn")}
        </TabsTrigger>
        <TabsTrigger value="signup" className="min-h-12 rounded-lg text-center leading-normal">
          {t("tabSignUp")}
        </TabsTrigger>
      </TabsList>

      <TabsContent value="signin">
        <SignInCard signUpOpen />
      </TabsContent>

      <TabsContent value="signup">
        <Card className={CARD}>
          <CardHeader className={CARD_PADDING}>
            <CardTitle className="leading-normal">
              <h2>{tu("title")}</h2>
            </CardTitle>
            <CardDescription className="leading-relaxed text-pretty">{tu("description")}</CardDescription>
          </CardHeader>
          <CardContent className={`space-y-5 ${CARD_PADDING} ${FORM_LOOK}`}>
            <Alert variant="info" className={NOTICE}>
              <Info aria-hidden="true" />
              <AlertDescription className="leading-relaxed text-pretty text-muted-foreground">{tu("notBbu")}</AlertDescription>
            </Alert>
            <SignUpForm />
          </CardContent>
        </Card>
      </TabsContent>
    </Tabs>
  );
}

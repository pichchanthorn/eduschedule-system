import { Info } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SignInForm } from "./sign-in-form";
import { SignUpForm } from "./sign-up-form";

export async function LoginTabs({ defaultTab }: { defaultTab: "signin" | "signup" }) {
  const t = await getTranslations("login");
  const ts = await getTranslations("signIn");
  const tu = await getTranslations("signUp");

  return (
    <Tabs defaultValue={defaultTab}>
      <TabsList aria-label={t("pathsLabel")}>
        <TabsTrigger value="signin">{t("tabSignIn")}</TabsTrigger>
        <TabsTrigger value="signup">{t("tabSignUp")}</TabsTrigger>
      </TabsList>

      <TabsContent value="signin">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>{ts("title")}</h2>
            </CardTitle>
            <CardDescription>{ts("description")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <Alert variant="info">
              <Info aria-hidden="true" />
              <AlertDescription>{ts("bbuNote")}</AlertDescription>
            </Alert>
            <SignInForm />
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="signup">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>{tu("title")}</h2>
            </CardTitle>
            <CardDescription>{tu("description")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <Alert variant="info">
              <Info aria-hidden="true" />
              <AlertDescription>{tu("notBbu")}</AlertDescription>
            </Alert>
            <SignUpForm />
          </CardContent>
        </Card>
      </TabsContent>
    </Tabs>
  );
}

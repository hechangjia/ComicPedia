import { AnimationPediaStudio } from "@/components/AnimationPediaStudio";
import { AnimationStyleGallery } from "@/components/AnimationStyleGallery";

export default function AnimationPage() {
  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <AnimationPediaStudio />
      <AnimationStyleGallery />
    </div>
  );
}

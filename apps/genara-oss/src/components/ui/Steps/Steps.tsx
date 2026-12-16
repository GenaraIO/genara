"use client";
import React, { createContext, useContext, useState, Fragment } from "react";
import { Check } from "lucide-react";
import styles from "./Steps.module.scss";

interface StepsContextValue {
  currentStep: number;
  totalSteps: number;
  goToStep: (index: number) => void;
}

const StepsContext = createContext<StepsContextValue | null>(null);

export function useSteps() {
  const ctx = useContext(StepsContext);
  if (!ctx) throw new Error("Steps subcomponents must be used within Steps.Root");
  return ctx;
}

interface RootProps {
  children: React.ReactNode;
  totalSteps: number;
  currentStep?: number;
  defaultStep?: number;
  onStepChange?: (step: number) => void;
}

function Root({
  children,
  totalSteps,
  currentStep: controlled,
  defaultStep = 0,
  onStepChange,
}: RootProps) {
  const [internal, setInternal] = useState(defaultStep);
  const isControlled = controlled !== undefined;
  const currentStep = isControlled ? controlled : internal;

  const goToStep = (index: number) => {
    if (!isControlled) setInternal(index);
    onStepChange?.(index);
  };

  return (
    <StepsContext.Provider value={{ currentStep, totalSteps, goToStep }}>
      {children}
    </StepsContext.Provider>
  );
}

interface IndicatorStep {
  title: string;
  description?: string;
}

type IndicatorProps =
  | { steps: IndicatorStep[]; onStepClick?: (index: number) => void; children?: never }
  | { children: React.ReactNode; steps?: never; onStepClick?: never };

function Indicator({ steps, children, onStepClick }: IndicatorProps) {
  const { currentStep, goToStep } = useSteps();

  if (children) {
    const childArray = React.Children.toArray(children);
    return (
      <div className={styles.indicator}>
        {childArray.map((child, index) => (
          <Fragment key={index}>
            {child}
            {index < childArray.length - 1 && (
              <div
                className={`${styles.stepConnector} ${currentStep > index ? styles.connectorActive : ""}`}
              />
            )}
          </Fragment>
        ))}
      </div>
    );
  }

  const handleClick = (index: number) => {
    goToStep(index);
    onStepClick?.(index);
  };

  return (
    <div className={styles.indicator}>
      {steps!.map((step, index) => (
        <Fragment key={index}>
          <div className={styles.stepItem}>
            <button
              type="button"
              className={`${styles.stepDot} ${currentStep >= index ? styles.active : ""} ${currentStep > index ? styles.completed : ""}`}
              aria-label={step.title}
              aria-current={currentStep === index ? "step" : undefined}
              onClick={() => handleClick(index)}>
              {currentStep > index ? <Check size={12} /> : index + 1}
            </button>
            <div className={styles.stepInfo}>
              <span className={styles.stepTitle}>{step.title}</span>
              {step.description && (
                <span className={styles.stepDescription}>{step.description}</span>
              )}
            </div>
          </div>

          {index < steps!.length - 1 && (
            <div
              className={`${styles.stepConnector} ${currentStep > index ? styles.connectorActive : ""}`}
            />
          )}
        </Fragment>
      ))}
    </div>
  );
}

export interface StepState {
  isActive: boolean;
  isCompleted: boolean;
  onClick: () => void;
}

interface StepProps {
  index: number;
  children: (state: StepState) => React.ReactNode;
}

function Step({ index, children }: StepProps) {
  const { currentStep, goToStep } = useSteps();
  return (
    <>
      {children({
        isActive: currentStep === index,
        isCompleted: currentStep > index,
        onClick: () => goToStep(index),
      })}
    </>
  );
}

interface ContentProps {
  index: number;
  children: React.ReactNode;
}

function Content({ index, children }: ContentProps) {
  const { currentStep } = useSteps();
  if (currentStep !== index) return null;
  return <>{children}</>;
}

function Actions({ children }: { children: React.ReactNode }) {
  return <div className={styles.actions}>{children}</div>;
}

const Steps = Object.assign(Root, {
  Indicator,
  Step,
  Content,
  Actions,
});

export default Steps;
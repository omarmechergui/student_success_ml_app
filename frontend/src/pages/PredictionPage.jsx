import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertCircle, CheckCircle2, Database, HelpCircle, Sparkles } from "lucide-react";
import { api } from "../services/api";
import { useAuth } from "../context/AuthContext";
import { ErrorState, LoadingState } from "../components/StateViews";

const STUDENT_INFO_FIELDS = ["age", "sex", "school", "address"];
const STUDY_HABIT_FIELDS = ["studytime", "failures", "absences"];
const SUPPORT_ENV_FIELDS = ["internet", "schoolsup", "famsup", "higher", "paid", "activities"];

const STUDYTIME_LABELS = {
  1: "1 — Less than 2 hours/week",
  2: "2 — 2 to 5 hours/week",
  3: "3 — 5 to 10 hours/week",
  4: "4 — More than 10 hours/week",
};

export default function PredictionPage() {
  const { isAdmin, isAuthenticated } = useAuth();
  const [mode, setMode] = useState("early");
  const [modelName, setModelName] = useState("Random Forest");
  const [schemaData, setSchemaData] = useState(null);
  const [formValues, setFormValues] = useState({});
  const [showMore, setShowMore] = useState(false);

  const [loadingSchema, setLoadingSchema] = useState(true);
  const [schemaError, setSchemaError] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [prediction, setPrediction] = useState(null);

  const loadSchema = useCallback(async (targetMode) => {
    setLoadingSchema(true);
    setSchemaError("");
    setPrediction(null);
    setSubmitError("");
    try {
      const data = await api.getFeatures(targetMode);
      setSchemaData(data);
      const defaults = {};
      for (const f of data.features) {
        defaults[f.name] = f.name === "G1" ? String(f.default_val) : f.default_val;
      }
      setFormValues(defaults);
    } catch (err) {
      setSchemaError(err.message);
    } finally {
      setLoadingSchema(false);
    }
  }, []);

  useEffect(() => {
    loadSchema(mode);
  }, [mode, loadSchema]);

  const handleFieldChange = (name, value) => {
    setFormValues((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitError("");
    setPrediction(null);

    // Client-side validation matching backend rules (especially explicit G1 0-20 check)
    if (mode === "midterm") {
      const rawG1 = String(formValues.G1 ?? "").trim();
      if (rawG1 === "") {
        setSubmitError("'First Period Grade' (G1) is required and must be between 0 and 20.");
        return;
      }
      const numG1 = Number(rawG1);
      if (Number.isNaN(numG1) || numG1 < 0 || numG1 > 20) {
        setSubmitError("'First Period Grade' (G1) must be a valid number between 0 and 20.");
        return;
      }
    }

    setSubmitting(true);
    try {
      const payloadFeatures = { ...formValues };
      if (mode === "midterm") {
        payloadFeatures.G1 = Number(formValues.G1);
      }
      const res = await api.predictStudent({
        mode,
        model_name: isAdmin && mode === "early" ? modelName : null,
        features: payloadFeatures,
      });
      setPrediction(res);
    } catch (err) {
      setSubmitError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  if (loadingSchema) return <LoadingState message="Loading prediction form schema..." />;
  if (schemaError) return <ErrorState error={schemaError} onRetry={() => loadSchema(mode)} />;
  if (!schemaData) return null;

  const schemaMap = Object.fromEntries(schemaData.features.map((f) => [f.name, f]));
  const habitFields = mode === "midterm" ? ["G1", ...STUDY_HABIT_FIELDS] : STUDY_HABIT_FIELDS;
  const primarySet = new Set([...STUDENT_INFO_FIELDS, ...habitFields, ...SUPPORT_ENV_FIELDS]);
  const secondaryFields = schemaData.features.filter((f) => !primarySet.has(f.name)).map((f) => f.name);

  const renderInput = (item) => {
    if (!item) return null;
    const val = formValues[item.name] ?? "";

    if (item.name === "G1") {
      return (
        <div key={item.name}>
          <label className="block text-xs font-semibold text-slate-700 mb-1" title={item.meaning}>
            First Period Grade (0–20) <span className="text-red-600">*</span>
          </label>
          <input
            type="text"
            inputMode="numeric"
            value={val}
            onChange={(e) => handleFieldChange("G1", e.target.value)}
            placeholder="0 to 20 (e.g. 14)"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
          />
          <p className="mt-1 text-[11px] text-slate-500">
            Enter a score from 0 to 20 (for example, 14 is a solid pass, below 10 needs support).
          </p>
        </div>
      );
    }

    if (item.name === "studytime") {
      return (
        <div key={item.name}>
          <label className="block text-xs font-semibold text-slate-700 mb-1" title={item.meaning}>
            {item.label}
          </label>
          <select
            value={Number(val)}
            onChange={(e) => handleFieldChange(item.name, Number(e.target.value))}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
          >
            {[1, 2, 3, 4].map((opt) => (
              <option key={opt} value={opt}>
                {STUDYTIME_LABELS[opt]}
              </option>
            ))}
          </select>
        </div>
      );
    }

    if (item.kind === "numeric") {
      const maxVal = item.name === "absences" ? 200 : item.max_val;
      return (
        <div key={item.name}>
          <label className="flex items-center gap-1 text-xs font-semibold text-slate-700 mb-1" title={item.meaning}>
            <span>{item.label}</span>
            <HelpCircle className="h-3.5 w-3.5 text-slate-400" />
          </label>
          <input
            type="number"
            min={item.min_val}
            max={maxVal}
            step={item.is_integer ? 1 : 0.5}
            value={val}
            onChange={(e) => handleFieldChange(item.name, e.target.value === "" ? "" : Number(e.target.value))}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
          />
          <p className="mt-1 text-[11px] text-slate-500">
            Range: {item.min_val}–{maxVal}
          </p>
        </div>
      );
    }

    const options = item.options || [];
    const isYesNo = options.length === 2 && options.includes("yes") && options.includes("no");
    return (
      <div key={item.name}>
        <label className="flex items-center gap-1 text-xs font-semibold text-slate-700 mb-1" title={item.meaning}>
          <span>{item.label}</span>
          <HelpCircle className="h-3.5 w-3.5 text-slate-400" />
        </label>
        <select
          value={String(val)}
          onChange={(e) => handleFieldChange(item.name, e.target.value)}
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
        >
          {options.map((opt) => (
            <option key={opt} value={opt}>
              {isYesNo ? (opt === "yes" ? "Yes" : "No") : opt}
            </option>
          ))}
        </select>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Mode & Model Selector */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              {isAdmin ? "Student Outcome Predictor" : "Check Student Academic Outlook"}
            </h2>
            <p className="text-sm text-slate-600">
              {isAdmin
                ? `All fields are dynamically derived from the backend schema (${schemaData.feature_count} features).`
                : "Fill in basic student, study, and attendance details below to get an estimate and helpful study tips."}
            </p>
          </div>

          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setMode("early")}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                mode === "early" ? "bg-white text-blue-700 shadow-xs" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {isAdmin ? "Early Prediction (No Grades)" : "Start of Term (No Grades Yet)"}
            </button>
            <button
              type="button"
              onClick={() => setMode("midterm")}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                mode === "midterm" ? "bg-white text-blue-700 shadow-xs" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {isAdmin ? "Mid-Term (With G1)" : "Mid-Term (With 1st Grade)"}
            </button>
          </div>
        </div>

        {isAdmin ? (
          mode === "early" ? (
            <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-slate-600">
                <strong>Early Mode:</strong> Excludes G1, G2, G3. Production Random Forest uses a 30% Failure threshold.
              </p>
              <div className="flex items-center gap-2 shrink-0">
                <label className="text-xs font-semibold text-slate-700">Model:</label>
                <select
                  value={modelName}
                  onChange={(e) => setModelName(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                >
                  <option value="Random Forest">Random Forest (Production @ 0.30)</option>
                  <option value="Logistic Regression">Logistic Regression (80/20 @ 0.50)</option>
                  <option value="Decision Tree">Decision Tree (80/20 @ 0.50)</option>
                  <option value="K-Nearest Neighbors (KNN)">KNN (80/20 @ 0.50)</option>
                </select>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-xs text-blue-900">
              <strong>Mid-Term Mode:</strong> Uses the student&apos;s First Period Grade (<strong>G1</strong>, 0–20)
              plus 30 early features via the saved Logistic Regression artifact (50% threshold). G2 and G3 remain excluded.
            </div>
          )
        ) : (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600">
            {mode === "early"
              ? "Tip: Start-of-term mode checks study habits, absences, and support without needing any exam grades."
              : "Tip: Mid-term mode uses your First Period Grade (0–20) along with study habits for an updated check."}
          </div>
        )}
      </div>

      {/* Dynamic Input Form */}
      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 mb-3">Student Information</h3>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {STUDENT_INFO_FIELDS.map((name) => renderInput(schemaMap[name]))}
            </div>
          </div>

          <div className="border-t border-slate-100 pt-5">
            <h3 className="text-sm font-semibold text-slate-900 mb-3">
              {mode === "midterm" ? "First-Period Grade & Study Habits" : "Study Habits"}
            </h3>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {habitFields.map((name) => renderInput(schemaMap[name]))}
            </div>
          </div>

          <div className="border-t border-slate-100 pt-5">
            <h3 className="text-sm font-semibold text-slate-900 mb-3">Support &amp; Environment</h3>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {SUPPORT_ENV_FIELDS.map((name) => renderInput(schemaMap[name]))}
            </div>
          </div>

          <div className="border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => setShowMore((s) => !s)}
              className="text-xs font-semibold text-blue-600 hover:underline"
            >
              {showMore ? "Hide" : "Show"} Additional Student Details ({secondaryFields.length} optional background fields)
            </button>
            {showMore && (
              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {secondaryFields.map((name) => renderInput(schemaMap[name]))}
              </div>
            )}
          </div>

          {submitError && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 flex items-start gap-2">
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0 text-red-600" />
              <span>{submitError}</span>
            </div>
          )}

          <div className="pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              <Sparkles className="h-4 w-4" />
              {submitting ? "Running Prediction..." : "Predict Student Outcome"}
            </button>
          </div>
        </div>
      </form>

      {/* Prediction Result */}
      {prediction && (
        <div
          className={`rounded-xl border p-6 space-y-4 ${
            prediction.predicted_class === 1
              ? "border-emerald-200 bg-emerald-50/70"
              : "border-amber-200 bg-amber-50/70"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              {prediction.predicted_class === 1 ? (
                <CheckCircle2 className="h-6 w-6 text-emerald-600" />
              ) : (
                <AlertCircle className="h-6 w-6 text-amber-600" />
              )}
              <div>
                <h3 className="text-lg font-bold text-slate-900">Prediction: {prediction.predicted_label}</h3>
                {isAdmin ? (
                  <p className="text-xs text-slate-600">
                    Model: {prediction.model_used} | Failure threshold: {Math.round(prediction.threshold_used * 100)}%
                  </p>
                ) : (
                  <p className="text-xs text-slate-600 mt-0.5">
                    {prediction.predicted_class === 1
                      ? "What this means: Your current study habits and background look on track for passing."
                      : "What this means: You may benefit from extra study time, tutoring, or attendance support."}
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="flex justify-between text-xs font-semibold text-slate-600 mb-1.5">
                <span>Probability of Passing (Success)</span>
                <span className="text-emerald-700">{Math.round(prediction.prob_success * 100)}%</span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full bg-emerald-600 rounded-full"
                  style={{ width: `${Math.round(prediction.prob_success * 100)}%` }}
                />
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="flex justify-between text-xs font-semibold text-slate-600 mb-1.5">
                <span>Probability of Failing (Risk)</span>
                <span className="text-amber-700">{Math.round(prediction.prob_failure * 100)}%</span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full bg-amber-600 rounded-full"
                  style={{ width: `${Math.round(prediction.prob_failure * 100)}%` }}
                />
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <h4 className="text-xs font-bold uppercase text-slate-700 mb-2">Key Factors</h4>
            <ul className="list-disc pl-5 space-y-1 text-sm text-slate-700">
              {prediction.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </div>

          <div
            className={`rounded-lg border p-3.5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between text-xs ${
              prediction.persisted
                ? "border-emerald-200 bg-white text-emerald-800"
                : "border-slate-200 bg-white text-slate-700"
            }`}
          >
            <div className="flex items-start gap-2">
              <Database
                className={`h-4 w-4 shrink-0 mt-0.5 ${
                  prediction.persisted ? "text-emerald-600" : "text-amber-600"
                }`}
              />
              <div>
                <div className="font-semibold">
                  {prediction.persisted
                    ? isAdmin
                      ? "Saved to MongoDB Prediction History"
                      : "Saved to My Prediction History"
                    : !isAuthenticated || prediction.persistence_status === "guest_not_persisted"
                    ? "Guest Prediction Complete (Not Saved)"
                    : "Not Saved to History"}
                  {isAdmin && prediction.prediction_id ? (
                    <span className="ml-2 font-mono text-[11px] font-normal text-slate-500">
                      ({prediction.prediction_id})
                    </span>
                  ) : null}
                </div>
                <div className="text-slate-600 mt-0.5">{prediction.persistence_message}</div>
              </div>
            </div>
            {prediction.persistence_status === "guest_not_persisted" ? (
              <Link
                to="/login"
                className="font-semibold text-blue-600 hover:underline shrink-0"
              >
                Sign In to Save History →
              </Link>
            ) : (
              <Link
                to="/history"
                className="font-semibold text-blue-600 hover:underline shrink-0"
              >
                Open Prediction History →
              </Link>
            )}
          </div>

          <p className="text-xs text-slate-600 border-t border-slate-200 pt-3">
            <strong>Important:</strong> {prediction.disclaimer}
          </p>
        </div>
      )}
    </div>
  );
}

"""
Student Success Predictor — Simple, Beginner-Friendly Application
=================================================================
A clean 4-page educational app designed for users with zero technical background:
    1. Home
    2. Explore Students
    3. Understand Student Patterns
    4. Predict a Student

All Machine Learning preprocessing, anti-leakage protection (excluding G1, G2, G3),
splitting, training, and model selection happen automatically behind the scenes.
"""

from __future__ import annotations

from pathlib import Path
import json
from typing import Any

import joblib
import matplotlib.pyplot as plt
import pandas as pd
import streamlit as st

from src.charts import (
    plot_absences_vs_result,
    plot_failures_vs_success,
    plot_studytime_vs_success,
)
from src.data_loader import (
    PASS_THRESHOLD,
    DatasetValidationError,
    create_target_column,
    get_column_label,
    get_column_meaning,
    get_dataset_summary,
    load_student_dataset,
)
from src.predict import (
    PRODUCTION_FAILURE_THRESHOLD,
    InputValidationError,
    build_feature_schema,
    explain_student_inputs,
    predict_student,
    validate_and_align_input,
)
from src.preprocessing import prepare_features_and_target, prepare_features_for_mode
from src.train import train_single_model

APP_DIR = Path(__file__).resolve().parent
DATA_PATH = APP_DIR / "student_data_original.csv"
CSS_PATH = APP_DIR / "assets" / "style.css"
MIDTERM_MODEL_PATH = APP_DIR / "models" / "midterm_pipeline.joblib"
MIDTERM_META_PATH = APP_DIR / "models" / "midterm_metadata.json"

PAGES = [
    "Home",
    "Explore Students",
    "Understand Student Patterns",
    "Predict a Student",
]

# Friendly labels for the most important form groups on Page 4
STUDENT_INFO_FIELDS = ["age", "sex", "school", "address"]
STUDY_HABIT_FIELDS = ["studytime", "failures", "absences"]
SUPPORT_ENV_FIELDS = ["internet", "schoolsup", "famsup", "higher", "paid", "activities"]


def load_custom_css() -> None:
    """Apply clean, flat light-theme CSS."""
    if CSS_PATH.exists():
        st.markdown(f"<style>{CSS_PATH.read_text(encoding='utf-8')}</style>", unsafe_allow_html=True)


def render_stat_card(label: str, value: str, color_class: str = "") -> None:
    """Render a minimal, rounded stat card."""
    cls = f"stat-value {color_class}".strip()
    st.markdown(
        f"""
        <div class="stat-card">
            <div class="stat-label">{label}</div>
            <div class="{cls}">{value}</div>
        </div>
        """,
        unsafe_allow_html=True,
    )


def render_fig(fig: plt.Figure) -> None:
    """Display a Matplotlib chart cleanly and free memory."""
    st.pyplot(fig, width="stretch")
    plt.close(fig)


@st.cache_data(show_spinner=False)
def get_dataset(csv_path_str: str) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Load the dataset and create the Pass/Fail target column."""
    raw_df = load_student_dataset(csv_path_str)
    df_with_target = create_target_column(raw_df, threshold=PASS_THRESHOLD)
    return raw_df, df_with_target


@st.cache_resource(show_spinner=False)
def get_ready_predictor(csv_path_str: str) -> tuple[Any, list[Any]]:
    """
    Refit the Phase 3 approved Random Forest pipeline (n_estimators=200, max_depth=8,
    random_state=42) on all 395 verified original records (excluding G1, G2, G3).
    No test-set model selection is performed here.
    """
    raw_df = load_student_dataset(csv_path_str)
    df_with_target = create_target_column(raw_df, threshold=PASS_THRESHOLD)
    prep = prepare_features_and_target(df_with_target)

    trained = train_single_model(
        model_name="Random Forest",
        X_train=prep.X,
        y_train=prep.y,
        numerical_columns=prep.numerical_columns,
        categorical_columns=prep.categorical_columns,
        random_state=42,
    )
    schema = build_feature_schema(prep.X)
    return trained.pipeline, schema


@st.cache_resource(show_spinner=False)
def get_midterm_predictor(csv_path_str: str) -> tuple[Any, list[Any], float]:
    """
    Load the independent Phase 8 Mid-Term Pipeline artifact (`models/midterm_pipeline.joblib`)
    trained with the 30 early features + First Period Grade (G1), excluding G2 and G3.
    """
    if not MIDTERM_MODEL_PATH.exists() or not MIDTERM_META_PATH.exists():
        raise FileNotFoundError(
            "Mid-Term model artifact not found. Run `python -m src.phase8_experiments` first."
        )
    pipeline = joblib.load(MIDTERM_MODEL_PATH)
    meta = json.loads(MIDTERM_META_PATH.read_text(encoding="utf-8"))
    threshold = float(meta.get("failure_threshold", 0.50))

    raw_df = load_student_dataset(csv_path_str)
    df_with_target = create_target_column(raw_df, threshold=PASS_THRESHOLD)
    prep = prepare_features_for_mode(df_with_target, mode="midterm")
    schema = build_feature_schema(prep.X)
    return pipeline, schema, threshold


def _go_to_predict() -> None:
    """Callback for the Home page 'Start Prediction' button."""
    st.session_state["active_page"] = "Predict a Student"


# =====================================================================
# PAGE 1: HOME
# =====================================================================
def page_home(df_with_target: pd.DataFrame) -> None:
    """Simple welcome page introducing the app and dataset overview."""
    st.markdown(
        """
        <div class="hero-card">
            <h1>Student Success Predictor</h1>
            <p>This application uses information about students to estimate whether they are likely to pass or fail.</p>
        </div>
        """,
        unsafe_allow_html=True,
    )

    st.subheader("How it works")
    c1, c2, c3 = st.columns(3)
    with c1:
        st.markdown(
            """
            <div class="step-box">
                <div class="step-number">Step 1</div>
                <div class="step-title">Explore student data</div>
                <div class="step-desc">Browse real student records and see what information is recorded.</div>
            </div>
            """,
            unsafe_allow_html=True,
        )
    with c2:
        st.markdown(
            """
            <div class="step-box">
                <div class="step-number">Step 2</div>
                <div class="step-title">Understand patterns</div>
                <div class="step-desc">See simple charts showing how study habits and attendance relate to results.</div>
            </div>
            """,
            unsafe_allow_html=True,
        )
    with c3:
        st.markdown(
            """
            <div class="step-box">
                <div class="step-number">Step 3</div>
                <div class="step-title">Try a prediction</div>
                <div class="step-desc">Enter details for a student and get an instant estimate with clear reasons.</div>
            </div>
            """,
            unsafe_allow_html=True,
        )

    st.markdown("<div style='height: 1rem;'></div>", unsafe_allow_html=True)

    st.button("Start Prediction", type="primary", on_click=_go_to_predict)

    st.markdown("---")
    st.subheader("Dataset Overview")
    summary = get_dataset_summary(df_with_target)

    s1, s2, s3 = st.columns(3)
    with s1:
        render_stat_card("Total Students", f"{summary['total_students']} students", "blue")
    with s2:
        render_stat_card("Passed", f"{summary['success_count']} students passed", "green")
    with s3:
        render_stat_card("Failed", f"{summary['failure_count']} students failed", "amber")


# =====================================================================
# PAGE 2: EXPLORE STUDENTS
# =====================================================================
def page_explore_students(raw_df: pd.DataFrame, df_with_target: pd.DataFrame) -> None:
    """Simple, readable student table with search, intuitive filter, and column guide."""
    st.title("Explore Students")
    st.write("Browse the student records used by this application and see what each column means.")

    summary = get_dataset_summary(df_with_target)
    c1, c2, c3 = st.columns(3)
    with c1:
        render_stat_card("Total Students", f"{summary['total_students']}", "blue")
    with c2:
        render_stat_card("Passed Students", f"{summary['success_count']}", "green")
    with c3:
        render_stat_card("Failed Students", f"{summary['failure_count']}", "amber")

    # Build a beginner-friendly display table
    display_df = raw_df.drop(columns=[c for c in ["G1", "G2", "G3"] if c in raw_df.columns]).copy()
    display_df.insert(0, "Outcome", df_with_target["result"].map({1: "Passed", 0: "Failed"}))

    # Intuitive search & filter controls
    f1, f2 = st.columns([1.2, 1])
    with f1:
        search_query = st.text_input(
            "Search students",
            placeholder="Type any value (e.g., GP, yes, teacher, 18)...",
        )
    with f2:
        outcome_filter = st.selectbox(
            "Filter by outcome",
            options=["All Students", "Passed", "Failed"],
        )

    filtered_df = display_df
    if outcome_filter != "All Students":
        filtered_df = filtered_df[filtered_df["Outcome"] == outcome_filter]

    if search_query.strip():
        q = search_query.strip().lower()
        mask = filtered_df.astype(str).apply(lambda col: col.str.lower().str.contains(q, regex=False)).any(axis=1)
        filtered_df = filtered_df[mask]

    if filtered_df.empty:
        st.info("No students match your current search or filter. Try clearing the search box.")
    else:
        st.caption(f"Showing {len(filtered_df)} of {len(display_df)} students")
        st.dataframe(filtered_df, width="stretch", height=380)

    with st.expander("What do the column names mean?"):
        guide_rows = [
            {
                "Column Name": col,
                "Simple Name": get_column_label(col),
                "Meaning": get_column_meaning(col),
            }
            for col in display_df.columns
            if col != "Outcome"
        ]
        st.dataframe(pd.DataFrame(guide_rows), width="stretch", hide_index=True)


# =====================================================================
# PAGE 3: UNDERSTAND STUDENT PATTERNS
# =====================================================================
def page_understand_patterns(df_with_target: pd.DataFrame) -> None:
    """Show ONLY the 3 core educational charts with simple explanations and insights."""
    st.title("Understand Student Patterns")
    st.write(
        "These three charts show common patterns in past student data. "
        "Remember: a pattern shows what often happens together — it does not prove that one thing causes another."
    )

    # Chart 1
    st.subheader("1. Study Time vs Success Rate")
    render_fig(plot_studytime_vs_success(df_with_target))
    st.markdown(
        """
        <div class="insight-box">
            <strong>What this chart shows:</strong> Each bar shows the percentage of students who passed based on how many hours they study each week.<br>
            <strong>Simple insight:</strong> Students who spend more hours studying each week tend to pass slightly more often, though many other factors also matter.
        </div>
        """,
        unsafe_allow_html=True,
    )

    # Chart 2
    st.subheader("2. Previous Failures vs Success Rate")
    render_fig(plot_failures_vs_success(df_with_target))
    st.markdown(
        """
        <div class="insight-box">
            <strong>What this chart shows:</strong> This chart compares the pass rate for students with 0, 1, 2, or 3 previous failed classes.<br>
            <strong>Simple insight:</strong> Students with no previous failed classes pass much more often than students who struggled with failed classes before.
        </div>
        """,
        unsafe_allow_html=True,
    )

    # Chart 3
    st.subheader("3. Absences vs Student Results")
    render_fig(plot_absences_vs_result(df_with_target))
    st.markdown(
        """
        <div class="insight-box">
            <strong>What this chart shows:</strong> This chart compares how many school days passing and failing students missed.<br>
            <strong>Simple insight:</strong> Students who failed often had more absences, though some students with absences still passed and some with few absences still struggled.
        </div>
        """,
        unsafe_allow_html=True,
    )


# =====================================================================
# PAGE 4: PREDICT A STUDENT
# =====================================================================
def _render_feature_input(item: Any) -> Any:
    """Render one beginner-friendly input widget for a feature schema item."""
    help_text = item.meaning

    if item.name == "studytime":
        study_map = {
            1: "1 — Less than 2 hours/week",
            2: "2 — 2 to 5 hours/week",
            3: "3 — 5 to 10 hours/week",
            4: "4 — More than 10 hours/week",
        }
        return st.selectbox(
            "Weekly Study Time",
            options=[1, 2, 3, 4],
            index=[1, 2, 3, 4].index(int(item.default_val)) if int(item.default_val) in [1, 2, 3, 4] else 1,
            format_func=lambda v: study_map[v],
            help=help_text,
        )

    if item.name == "failures":
        return st.number_input(
            "Previous Failed Classes",
            min_value=0,
            max_value=4,
            value=int(item.default_val),
            step=1,
            help=help_text,
        )

    if item.name == "G1":
        return st.text_input(
            "First Period Grade (0–20)",
            value=str(int(item.default_val)),
            help="First period grade on the 0 to 20 scale.",
        )

    if item.name == "absences":
        return st.number_input(
            "Number of School Absences",
            min_value=0,
            max_value=200,
            value=int(item.default_val),
            step=1,
            help=help_text,
        )

    if item.kind == "numeric":
        return st.number_input(
            item.label,
            min_value=int(item.min_val) if item.is_integer else float(item.min_val),
            max_value=int(item.max_val) if item.is_integer else float(item.max_val),
            value=int(item.default_val) if item.is_integer else float(item.default_val),
            step=1 if item.is_integer else 0.5,
            help=help_text,
        )

    options = item.options or [str(item.default_val)]
    if set(options) == {"yes", "no"}:
        labels = {"yes": "Yes", "no": "No"}
        def_idx = options.index(item.default_val) if item.default_val in options else 0
        return st.selectbox(
            item.label,
            options=options,
            index=def_idx,
            format_func=lambda v: labels.get(v, v),
            help=help_text,
        )

    def_idx = options.index(item.default_val) if item.default_val in options else 0
    return st.selectbox(
        item.label,
        options=options,
        index=def_idx,
        help=help_text,
    )


def page_predict_student() -> None:
    """Clean, grouped student prediction form supporting Early and Mid-Term modes."""
    st.title("Predict a Student")
    st.write(
        "Choose when you are making the prediction, adjust the student details below, "
        "and click **Predict Student Outcome**. The starting values are example values — change them to match the student."
    )

    mode_choice = st.radio(
        "Prediction Timing",
        [
            "Early Prediction (Start of Year — No Grades)",
            "Mid-Term Prediction (After 1st Period Grade G1)",
        ],
        horizontal=True,
    )
    is_midterm = mode_choice.startswith("Mid-Term")

    if is_midterm:
        st.info(
            "**Mid-Term Mode:** Uses the student's First Period Grade (**G1**, 0–20) alongside their "
            "early habits and background. Assumes G1 is already available. (G2 and G3 are never used.)"
        )
        with st.spinner("Loading Mid-Term prediction tool..."):
            pipeline, schema, active_threshold = get_midterm_predictor(str(DATA_PATH))
        active_mode = "midterm"
        habit_fields = ["G1"] + STUDY_HABIT_FIELDS
    else:
        st.caption(
            "**Early Mode:** Estimates risk at the start of the school year using 30 early-term details only (no grades used)."
        )
        with st.spinner("Preparing prediction tool..."):
            pipeline, schema = get_ready_predictor(str(DATA_PATH))
        active_threshold = PRODUCTION_FAILURE_THRESHOLD
        active_mode = "early"
        habit_fields = STUDY_HABIT_FIELDS

    schema_map = {item.name: item for item in schema}
    primary_fields = set(STUDENT_INFO_FIELDS + habit_fields + SUPPORT_ENV_FIELDS)
    secondary_fields = [item.name for item in schema if item.name not in primary_fields]

    user_inputs: dict[str, Any] = {}

    with st.form("simple_prediction_form"):
        st.subheader("Student Information")
        cols1 = st.columns(2)
        for idx, name in enumerate(STUDENT_INFO_FIELDS):
            if name in schema_map:
                with cols1[idx % 2]:
                    user_inputs[name] = _render_feature_input(schema_map[name])

        st.subheader("Study Habits" if not is_midterm else "First-Period Grade & Study Habits")
        cols2 = st.columns(len(habit_fields))
        for idx, name in enumerate(habit_fields):
            if name in schema_map:
                with cols2[idx % len(habit_fields)]:
                    user_inputs[name] = _render_feature_input(schema_map[name])

        st.subheader("Support & Environment")
        cols3 = st.columns(3)
        for idx, name in enumerate(SUPPORT_ENV_FIELDS):
            if name in schema_map:
                with cols3[idx % 3]:
                    user_inputs[name] = _render_feature_input(schema_map[name])

        with st.expander("More Student Details (Optional — Example Values Pre-filled)"):
            cols4 = st.columns(3)
            for idx, name in enumerate(secondary_fields):
                with cols4[idx % 3]:
                    user_inputs[name] = _render_feature_input(schema_map[name])

        submitted = st.form_submit_button("Predict Student Outcome", type="primary")

    if submitted:
        try:
            aligned_df = validate_and_align_input(user_inputs, schema)
            output = predict_student(
                pipeline,
                aligned_df,
                failure_threshold=active_threshold,
            )
            reasons = explain_student_inputs(user_inputs, output.predicted_class, mode=active_mode)

            fail_pct = round(output.prob_failure * 100)
            pass_pct = round(output.prob_success * 100)
            th_pct = round(active_threshold * 100)

            st.markdown("---")
            if output.predicted_class == 1:
                st.markdown(
                    f"""
                    <div class="outcome-pass">
                        <div class="outcome-title">Prediction: Likely to Pass</div>
                        <div class="outcome-prob">Estimated probability of passing: {pass_pct}% | Estimated probability of failing: {fail_pct}%</div>
                    </div>
                    """,
                    unsafe_allow_html=True,
                )
                st.progress(min(max(output.prob_success, 0.0), 1.0))
            else:
                st.markdown(
                    f"""
                    <div class="outcome-risk">
                        <div class="outcome-title">Prediction: At Risk of Failing</div>
                        <div class="outcome-prob">Estimated probability of failing: {fail_pct}% | Estimated probability of passing: {pass_pct}%</div>
                    </div>
                    """,
                    unsafe_allow_html=True,
                )
                st.progress(min(max(output.prob_failure, 0.0), 1.0))

            st.caption(
                f"The {th_pct}% threshold means that when the model estimates a Failure probability of {th_pct}% or higher, "
                "the student is flagged as At Risk of Failing. "
                "This is an early-warning signal, not a guarantee that the student will fail."
            )

            st.subheader("Why?")
            for reason in reasons:
                st.markdown(f"- {reason}")

            st.info(
                "This prediction is an estimate based on patterns in past student data, not a guarantee. "
                "It should never be used as a final judgment about a student's ability or future."
            )
        except InputValidationError as exc:
            st.error(f"Please check the entered values: {exc}")
        except Exception as exc:
            st.error(f"Something went wrong while making the prediction: {exc}")


# =====================================================================
# MAIN APP ENTRYPOINT
# =====================================================================
def main() -> None:
    st.set_page_config(
        page_title="Student Success Predictor",
        page_icon="🎓",
        layout="wide",
        initial_sidebar_state="expanded",
    )
    load_custom_css()

    if "active_page" not in st.session_state or st.session_state["active_page"] not in PAGES:
        st.session_state["active_page"] = "Home"

    st.sidebar.title("🎓 Student Success")
    selected_page = st.sidebar.radio(
        "Navigation",
        PAGES,
        key="active_page",
    )

    try:
        raw_df, df_with_target = get_dataset(str(DATA_PATH))
    except DatasetValidationError as exc:
        st.error(f"Could not load student data: {exc}")
        st.stop()
    except Exception as exc:
        st.error(f"Unexpected error loading data: {exc}")
        st.stop()

    if selected_page == "Home":
        page_home(df_with_target)
    elif selected_page == "Explore Students":
        page_explore_students(raw_df, df_with_target)
    elif selected_page == "Understand Student Patterns":
        page_understand_patterns(df_with_target)
    elif selected_page == "Predict a Student":
        page_predict_student()


if __name__ == "__main__":
    main()

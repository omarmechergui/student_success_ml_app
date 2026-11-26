"""
Data loading, validation, target generation, and column metadata utilities.

Beginner Note:
Machine Learning starts with understanding and validating your data.
In this module, we safely load `student_data.csv` without modifying the
original file and create our binary target column `result`.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any

import pandas as pd

TARGET_COLUMN = "result"
FINAL_GRADE_COLUMN = "G3"
LEAKAGE_COLUMNS = ["G1", "G2", "G3"]
PASS_THRESHOLD = 10


class DatasetValidationError(Exception):
    """Raised when the CSV file is missing, unreadable, empty, or malformed."""


@dataclass(frozen=True)
class ColumnInfo:
    """Human-readable label, meaning, and friendly guidance for each dataset column."""

    label: str
    meaning: str
    tunisian_hint: str


# Beginner-friendly metadata for every column in student_data.csv
COLUMN_METADATA: dict[str, ColumnInfo] = {
    "school": ColumnInfo(
        label="Student School",
        meaning="Student's school ('GP' = Gabriel Pereira, 'MS' = Mousinho da Silveira).",
        tunisian_hint="المدرسة متاع التلميذ (GP أو MS).",
    ),
    "sex": ColumnInfo(
        label="Gender",
        meaning="Student's gender ('F' = Female, 'M' = Male).",
        tunisian_hint="جنس التلميذ (أنثى F أو ذكر M).",
    ),
    "age": ColumnInfo(
        label="Student Age",
        meaning="Student's age in years (typically 15 to 22).",
        tunisian_hint="عمر التلميذ بالسنين.",
    ),
    "address": ColumnInfo(
        label="Home Address Type",
        meaning="Home area ('U' = Urban / city, 'R' = Rural / countryside).",
        tunisian_hint="نوعية السكن: مدينة (U) ولا ريف (R).",
    ),
    "famsize": ColumnInfo(
        label="Family Size",
        meaning="Family size ('LE3' = 3 or fewer people, 'GT3' = more than 3 people).",
        tunisian_hint="حجم العائلة (أقل ولا يساوي 3 = LE3، أكثر من 3 = GT3).",
    ),
    "Pstatus": ColumnInfo(
        label="Parents' Cohabitation Status",
        meaning="Whether parents live together ('T' = Together, 'A' = Apart).",
        tunisian_hint="الوالدين عايشين مع بعضهم (T) ولا منفصلين (A).",
    ),
    "Medu": ColumnInfo(
        label="Mother's Education Level",
        meaning="0 = none, 1 = primary (4th grade), 2 = 5th-9th grade, 3 = secondary, 4 = higher education.",
        tunisian_hint="مستوى تعليم الأم من 0 (بلا دراسة) إلى 4 (تعليم عالي).",
    ),
    "Fedu": ColumnInfo(
        label="Father's Education Level",
        meaning="0 = none, 1 = primary (4th grade), 2 = 5th-9th grade, 3 = secondary, 4 = higher education.",
        tunisian_hint="مستوى تعليم الأب من 0 إلى 4.",
    ),
    "Mjob": ColumnInfo(
        label="Mother's Job",
        meaning="Mother's occupation ('teacher', 'health', 'services', 'at_home', 'other').",
        tunisian_hint="خدمة الأم.",
    ),
    "Fjob": ColumnInfo(
        label="Father's Job",
        meaning="Father's occupation ('teacher', 'health', 'services', 'at_home', 'other').",
        tunisian_hint="خدمة الأب.",
    ),
    "reason": ColumnInfo(
        label="Reason for Choosing School",
        meaning="Reason to choose this school ('home', 'reputation', 'course', 'other').",
        tunisian_hint="علاش التلميذ اختار المدرسة هاذي.",
    ),
    "guardian": ColumnInfo(
        label="Student Guardian",
        meaning="Primary guardian ('mother', 'father', 'other').",
        tunisian_hint="شكون الولي متاع التلميذ.",
    ),
    "traveltime": ColumnInfo(
        label="Home-to-School Travel Time",
        meaning="1 = <15 min, 2 = 15-30 min, 3 = 30 min-1 hour, 4 = >1 hour.",
        tunisian_hint="الوقت متاع الطريق من الدار للمدرسة (من 1 قصير لـ 4 طويل).",
    ),
    "studytime": ColumnInfo(
        label="Weekly Study Time",
        meaning="Weekly study hours: 1 = <2h, 2 = 2-5h, 3 = 5-10h, 4 = >10h.",
        tunisian_hint="قداش يقرا في الجمعة (1 أقل من ساعتين ... 4 أكثر من 10 سوايع).",
    ),
    "failures": ColumnInfo(
        label="Previous Failures",
        meaning="Number of past class failures (0, 1, 2, or 3+).",
        tunisian_hint="عدد مرات الرسوب السابقة (قداش من عام طاح قبل).",
    ),
    "schoolsup": ColumnInfo(
        label="Extra School Support",
        meaning="Extra educational support from the school ('yes' or 'no').",
        tunisian_hint="ياخذ في دعم دراسي إضافي من المدرسة؟",
    ),
    "famsup": ColumnInfo(
        label="Family Educational Support",
        meaning="Educational support from family ('yes' or 'no').",
        tunisian_hint="العائلة تعاون فيه في القراية؟",
    ),
    "paid": ColumnInfo(
        label="Extra Paid Classes",
        meaning="Attends extra paid tutoring classes ('yes' or 'no').",
        tunisian_hint="يقرا في دروس خصوصية (إيتيد)؟",
    ),
    "activities": ColumnInfo(
        label="Extra-Curricular Activities",
        meaning="Participates in extra-curricular activities like sports or clubs ('yes' or 'no').",
        tunisian_hint="يشارك في أنشطة ثقافية ولا رياضية؟",
    ),
    "nursery": ColumnInfo(
        label="Attended Nursery School",
        meaning="Attended preschool/nursery ('yes' or 'no').",
        tunisian_hint="قرى في الروضة قبل؟",
    ),
    "higher": ColumnInfo(
        label="Wants Higher Education",
        meaning="Plans to pursue higher education / university ('yes' or 'no').",
        tunisian_hint="ناوي يكمل قرايتو في الجامعة؟",
    ),
    "internet": ColumnInfo(
        label="Internet Access",
        meaning="Has internet access at home ('yes' or 'no').",
        tunisian_hint="عندو إنترنت في الدار؟",
    ),
    "romantic": ColumnInfo(
        label="In a Romantic Relationship",
        meaning="Currently in a romantic relationship ('yes' or 'no').",
        tunisian_hint="في علاقة عاطفية؟",
    ),
    "famrel": ColumnInfo(
        label="Family Relationship Quality",
        meaning="Quality of family relationships from 1 (very bad) to 5 (excellent).",
        tunisian_hint="علاقة التلميذ مع عايلتو من 1 (خايبة) لـ 5 (ممتازة).",
    ),
    "freetime": ColumnInfo(
        label="Free Time After School",
        meaning="Free time after school from 1 (very low) to 5 (very high).",
        tunisian_hint="وقت الفراغ بعد القراية (من 1 لـ 5).",
    ),
    "goout": ColumnInfo(
        label="Going Out with Friends",
        meaning="Frequency of going out with friends from 1 (very low) to 5 (very high).",
        tunisian_hint="قداش يخرج مع صحابو (من 1 شوية لـ 5 برشا).",
    ),
    "Dalc": ColumnInfo(
        label="Workday Alcohol Consumption",
        meaning="Workday consumption scale from 1 (very low) to 5 (very high).",
        tunisian_hint="استهلاك الكحول أيام القراية من 1 (شوية برشا) لـ 5 (برشا).",
    ),
    "Walc": ColumnInfo(
        label="Weekend Alcohol Consumption",
        meaning="Weekend consumption scale from 1 (very low) to 5 (very high).",
        tunisian_hint="استهلاك الكحول في الويكاند من 1 لـ 5.",
    ),
    "health": ColumnInfo(
        label="Current Health Status",
        meaning="Health status from 1 (very bad) to 5 (very good).",
        tunisian_hint="الحالة الصحية من 1 (تاعبة) لـ 5 (لاباس عليها).",
    ),
    "absences": ColumnInfo(
        label="School Absences",
        meaning="Number of school absences during the term (0 to 93).",
        tunisian_hint="عدد الغيابات متاع التلميذ.",
    ),
    "G1": ColumnInfo(
        label="First Period Grade",
        meaning="First period grade (0 to 20). EXCLUDED from early prediction to prevent data leakage.",
        tunisian_hint="معدل الثلاثي الأول (نحيوه خاطر وقت البداية ما يكونش موجود).",
    ),
    "G2": ColumnInfo(
        label="Second Period Grade",
        meaning="Second period grade (0 to 20). EXCLUDED from early prediction to prevent data leakage.",
        tunisian_hint="معدل الثلاثي الثاني (نحيوه زادة باش ما يصيرش تسرب بيانات).",
    ),
    "G3": ColumnInfo(
        label="Final Grade",
        meaning="Final grade (0 to 20). Used ONLY to create the Pass/Fail target (G3 >= 10).",
        tunisian_hint="المعدل النهائي: نستعملوه كان باش نصنعو بيه الهدف (ناجح >= 10 ولا راسب < 10).",
    ),
    "result": ColumnInfo(
        label="Target Result (Pass/Fail)",
        meaning="Binary target created from G3: 1 = Success (G3 >= 10), 0 = Failure (G3 < 10).",
        tunisian_hint="النتيجة: 1 يعني ناجح، 0 يعني راسب.",
    ),
}


def get_column_label(col_name: str) -> str:
    """Return a beginner-friendly label for a dataset column."""
    info = COLUMN_METADATA.get(col_name)
    return info.label if info else col_name


def get_column_meaning(col_name: str) -> str:
    """Return a plain-English meaning for a dataset column."""
    info = COLUMN_METADATA.get(col_name)
    return info.meaning if info else "Feature column from the student dataset."


def get_column_tunisian_hint(col_name: str) -> str:
    """Return a short Arabic/Tunisian explanation for a dataset column."""
    info = COLUMN_METADATA.get(col_name)
    return info.tunisian_hint if info else ""


def load_student_dataset(csv_path: str | Path) -> pd.DataFrame:
    """
    Safely load and validate the student dataset from disk.

    Raises DatasetValidationError with clear beginner-friendly messages
    if the file is missing, malformed, empty, or lacks the `G3` column.
    """
    path = Path(csv_path)

    if not path.exists():
        raise DatasetValidationError(
            f"Dataset file not found at: '{path}'. "
            "Please make sure 'student_data.csv' is inside the application folder."
        )

    if not path.is_file():
        raise DatasetValidationError(
            f"Expected a CSV file at '{path}', but found a folder or invalid path."
        )

    try:
        df = pd.read_csv(path)
    except pd.errors.EmptyDataError as exc:
        raise DatasetValidationError(
            "The CSV file is empty. Please provide a valid dataset with student records."
        ) from exc
    except pd.errors.ParserError as exc:
        raise DatasetValidationError(
            f"Could not parse '{path.name}' as a valid CSV file. Details: {exc}"
        ) from exc
    except Exception as exc:
        raise DatasetValidationError(
            f"Unexpected error while reading '{path.name}': {exc}"
        ) from exc

    if df.empty or len(df.columns) == 0:
        raise DatasetValidationError(
            "The dataset loaded with 0 rows or 0 columns. Nothing to analyze."
        )

    if FINAL_GRADE_COLUMN not in df.columns:
        raise DatasetValidationError(
            f"Required target source column '{FINAL_GRADE_COLUMN}' is missing from the dataset. "
            f"Available columns: {', '.join(df.columns.astype(str))}"
        )

    # Validate that G3 can be converted to numeric grades
    g3_numeric = pd.to_numeric(df[FINAL_GRADE_COLUMN], errors="coerce")
    if g3_numeric.isna().all():
        raise DatasetValidationError(
            f"Column '{FINAL_GRADE_COLUMN}' does not contain valid numeric grades."
        )

    return df


def create_target_column(df: pd.DataFrame, threshold: int = PASS_THRESHOLD) -> pd.DataFrame:
    """
    Return a copy of the DataFrame with the binary target `result` added.

    Rule:
        result = 1 if G3 >= 10 else 0
    Never mutates the caller's DataFrame in place.
    """
    if FINAL_GRADE_COLUMN not in df.columns:
        raise DatasetValidationError(
            f"Cannot create target column because '{FINAL_GRADE_COLUMN}' is missing."
        )

    data = df.copy()
    g3_values = pd.to_numeric(data[FINAL_GRADE_COLUMN], errors="coerce")

    if g3_values.isna().any():
        bad_count = int(g3_values.isna().sum())
        raise DatasetValidationError(
            f"Found {bad_count} row(s) where '{FINAL_GRADE_COLUMN}' is missing or non-numeric. "
            "Cannot assign a Pass/Fail target for those rows."
        )

    data[TARGET_COLUMN] = (g3_values >= threshold).astype(int)
    return data


def get_dataset_summary(df_with_target: pd.DataFrame) -> dict[str, Any]:
    """Compute high-level KPI metrics for the Dashboard and Explorer."""
    total_students = int(len(df_with_target))
    success_count = int((df_with_target[TARGET_COLUMN] == 1).sum())
    failure_count = int((df_with_target[TARGET_COLUMN] == 0).sum())

    success_pct = (success_count / total_students * 100.0) if total_students > 0 else 0.0
    failure_pct = (failure_count / total_students * 100.0) if total_students > 0 else 0.0

    # Original columns count excludes the derived 'result' column if present
    original_cols = [c for c in df_with_target.columns if c != TARGET_COLUMN]
    missing_values = int(df_with_target[original_cols].isna().sum().sum())
    duplicate_rows = int(df_with_target[original_cols].duplicated().sum())

    return {
        "total_students": total_students,
        "success_count": success_count,
        "failure_count": failure_count,
        "success_pct": success_pct,
        "failure_pct": failure_pct,
        "num_columns": len(original_cols),
        "missing_values": missing_values,
        "duplicate_rows": duplicate_rows,
    }


def build_column_dictionary_df(df: pd.DataFrame) -> pd.DataFrame:
    """Create a summary table of columns, friendly labels, data types, missing counts, and meanings."""
    rows = []
    for col in df.columns:
        rows.append(
            {
                "Column": col,
                "Friendly Label": get_column_label(col),
                "Data Type": str(df[col].dtype),
                "Missing Values": int(df[col].isna().sum()),
                "Unique Values": int(df[col].nunique(dropna=True)),
                "Meaning": get_column_meaning(col),
            }
        )
    return pd.DataFrame(rows)

# Student Success Predictor — Beginner-Friendly ML Learning App

An interactive **Streamlit** application built in Python to help beginners explore `student_data.csv`, understand every step of a Machine Learning pipeline without data leakage, compare 4 classification models, and predict whether a student is likely to pass (`G3 >= 10`) or need early support (`G3 < 10`).

---

## Project Structure

```text
student_success_ml_app/
├── app.py                   # Main Streamlit dashboard & 8 interactive pages
├── requirements.txt         # Python dependencies
├── README.md                # Setup, usage, and ML pipeline guide
├── student_data.csv         # Copy of the dataset (original file untouched)
├── .streamlit/
│   └── config.toml          # Light theme configuration (white bg + blue accent)
├── assets/
│   └── style.css            # Clean cards, educational callouts, and typography
├── src/
│   ├── __init__.py
│   ├── data_loader.py       # CSV loading, validation, target creation, metadata
│   ├── preprocessing.py     # Leakage removal, X/y split, ColumnTransformer, Train/Test split
│   ├── train.py             # Logistic Regression, Decision Tree, Random Forest, KNN pipelines
│   ├── evaluate.py          # Accuracy, Precision, Recall, F1, Failure Recall, ROC-AUC, CM
│   ├── predict.py           # Dynamic input schema, validation, safe prediction
│   ├── charts.py            # Matplotlib & Seaborn visualizations
│   └── concepts.py          # 20 beginner-friendly ML concepts with dataset examples
└── tests/
    └── test_pipeline.py     # Automated pytest suite
```

---

## Windows PowerShell Setup & Run Commands

Open PowerShell inside `student_success_ml_app` and run:

```powershell
# Note: Python 3.12 is recommended on Windows (Python 3.15's scipy _flapack DLL may be blocked by Windows Application Control).
# A ready-to-use Python 3.12.10 .venv is already created in this folder.
.venv\Scripts\Activate.ps1
python -m streamlit run app.py
```

*(Using `python -m streamlit run app.py` instead of `streamlit.exe` avoids Windows Application Control blocks on pip-generated `.exe` shims.)*

If creating the virtual environment from scratch:

```powershell
py -3.12 -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python -m streamlit run app.py
```

To run the automated tests:

```powershell
python -m pytest -v
```

---

## Early Prediction & Anti-Data Leakage Design

- **Target Creation:** `result = 1 if G3 >= 10 else 0`
- **Leakage Columns Removed:** `G1`, `G2`, and `G3` are strictly excluded from input features `X` because early prediction happens before term grades exist.
- **No Preprocessing Leakage:** `SimpleImputer`, `OneHotEncoder(handle_unknown="ignore")`, and `StandardScaler` (for Logistic Regression and KNN only) live inside a `Scikit-learn Pipeline` + `ColumnTransformer` and are fitted **only on `X_train`**.

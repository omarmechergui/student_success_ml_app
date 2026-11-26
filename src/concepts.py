"""
Beginner-friendly Machine Learning concepts tailored to the Student Success dataset.
Includes simple English explanations, Arabic/Tunisian notes, concrete dataset examples,
and why each concept matters in this project.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class MLConcept:
    """Educational card content for one Machine Learning concept."""

    title: str
    category: str
    simple_explanation: str
    tunisian_explanation: str
    dataset_example: str
    why_needed: str


ML_CONCEPTS: list[MLConcept] = [
    MLConcept(
        title="What is Machine Learning?",
        category="Foundations",
        simple_explanation=(
            "Machine Learning (ML) is a way of teaching computers to learn patterns from "
            "past data instead of writing manual if/else rules for every single case."
        ),
        tunisian_explanation=(
            "الذكاء الاصطناعي التعلّمي (ML) يخلي البيسي يتعلّم القواعد وحدو من تجارب قديمة بلاش ما نكتبو كل شرط بيدينا."
        ),
        dataset_example=(
            "The model looks at 395 past students (their study time, absences, past failures) "
            "to learn what usually leads to passing or failing."
        ),
        why_needed=(
            "Student outcomes depend on many interacting factors. ML discovers patterns across "
            "all 30 early features at once."
        ),
    ),
    MLConcept(
        title="What is Classification?",
        category="Foundations",
        simple_explanation=(
            "Classification is a type of Machine Learning task where the model predicts a "
            "category or label (such as 'Pass' vs 'Fail', or 'Spam' vs 'Not Spam') instead of a continuous number."
        ),
        tunisian_explanation=(
            "التصنيف (Classification) هو وقتلي المودال يتوقع فئة ولا صنف معيّن، موش رقم مستمر."
        ),
        dataset_example=(
            "Instead of predicting an exact score like 13.4 out of 20, we classify each student "
            "into Pass or Fail."
        ),
        why_needed=(
            "Schools often need a clear early alert (likely to pass vs needs support) to act quickly."
        ),
    ),
    MLConcept(
        title="What is Binary Classification?",
        category="Foundations",
        simple_explanation=(
            "Binary Classification is classification with exactly two possible outcomes: 0 or 1."
        ),
        tunisian_explanation=(
            "التصنيف الثنائي يعني فما كان زوج اختيارات لا غير: 1 (ناجح) أو 0 (راسب)."
        ),
        dataset_example=(
            "We define `result = 1` if `G3 >= 10` (Success) and `result = 0` if `G3 < 10` (Failure)."
        ),
        why_needed=(
            "Simplifies the prediction into an actionable yes/no signal for early student support."
        ),
    ),
    MLConcept(
        title="Features (X)",
        category="Data & Variables",
        simple_explanation=(
            "Features (written as X) are the input clues or columns the model uses to make a prediction."
        ),
        tunisian_explanation=(
            "الخصائص (X) هي المعطيات اللي نعطيوها للمودال باش يبني عليها التوقع متاعو."
        ),
        dataset_example=(
            "`studytime`, `failures`, `absences`, `age`, `internet`, and `schoolsup` are all part of X."
        ),
        why_needed=(
            "Without informative early features, the model would have nothing to learn from."
        ),
    ),
    MLConcept(
        title="Target (y)",
        category="Data & Variables",
        simple_explanation=(
            "The Target (written as y) is the answer we want the model to learn and predict."
        ),
        tunisian_explanation=(
            "الهدف (y) هو الإجابة الصحيحة اللي نحبو المودال يتعلّم يتوقعها."
        ),
        dataset_example=(
            "`y` is our `result` column (1 for Success, 0 for Failure), derived from `G3`."
        ),
        why_needed=(
            "Supervised Machine Learning needs known answers during training to measure mistakes and improve."
        ),
    ),
    MLConcept(
        title="Training Data",
        category="Splitting & Leakage",
        simple_explanation=(
            "Training data is the portion of the dataset (typically 80%) used to teach the model."
        ),
        tunisian_explanation=(
            "بيانات التدريب هي الجزء الكبير من الداتا (مثلاً 80%) اللي يتعلّم منو المودال."
        ),
        dataset_example=(
            "With 395 students and a 20% test split, 316 students are used for training."
        ),
        why_needed=(
            "The model needs examples with known outcomes to adjust its internal parameters."
        ),
    ),
    MLConcept(
        title="Testing Data",
        category="Splitting & Leakage",
        simple_explanation=(
            "Testing data is the held-out portion (typically 20%) that the model NEVER sees during training. "
            "It simulates brand-new future students."
        ),
        tunisian_explanation=(
            "بيانات الاختبار (20%) مخبّية على المودال وقت التدريب، باش نمتحنوه في حاجات جديدة ما شافهاش قبل."
        ),
        dataset_example=(
            "79 unseen students are tested after training to measure real-world performance."
        ),
        why_needed=(
            "A model can memorize training rows! Testing on unseen rows shows whether it truly generalized."
        ),
    ),
    MLConcept(
        title="Data Leakage",
        category="Splitting & Leakage",
        simple_explanation=(
            "Data Leakage occurs when information from the answer or future sneaks into the training features "
            "or preprocessing, giving unrealistically high scores that fail in real life."
        ),
        tunisian_explanation=(
            "تسرب البيانات (Data Leakage) هو وقتلي المودال يغش بمعلومات ما تكونش موجودة وقت التوقع الحقيقي."
        ),
        dataset_example=(
            "Keeping `G1`, `G2`, or `G3` in X is leakage for early prediction. Scaling before splitting is also leakage."
        ),
        why_needed=(
            "Removing `G1`, `G2`, `G3` and fitting preprocessing inside a Pipeline keeps our evaluation honest."
        ),
    ),
    MLConcept(
        title="Encoding",
        category="Preprocessing",
        simple_explanation=(
            "Encoding converts text categories (words) into numbers so mathematical ML models can process them."
        ),
        tunisian_explanation=(
            "الترميز (Encoding) يحوّل الكلمات والنصوص لأرقام خاطر المودال يفهم كان الحساب والأرقام."
        ),
        dataset_example=(
            "Columns like `internet` ('yes'/'no') and `Mjob` ('teacher', 'health', 'other') must be encoded."
        ),
        why_needed=(
            "Scikit-learn models like Logistic Regression and KNN cannot multiply or measure distance on raw text."
        ),
    ),
    MLConcept(
        title="One-Hot Encoding",
        category="Preprocessing",
        simple_explanation=(
            "One-Hot Encoding creates a separate 0/1 column for each category value instead of assigning arbitrary numbers "
            "like 1, 2, 3 (which would falsely imply order)."
        ),
        tunisian_explanation=(
            "يصنع عمود جديد فيه 0 ولا 1 لكل اختيار، باش ما يظنّش المودال إنو اختيار أكبر من اختيار آخر."
        ),
        dataset_example=(
            "`Mjob` becomes columns like `Mjob_teacher` (0 or 1), `Mjob_health` (0 or 1), etc."
        ),
        why_needed=(
            "Prevents the model from thinking 'teacher' (4) is numerically greater than 'at_home' (1)."
        ),
    ),
    MLConcept(
        title="Scaling",
        category="Preprocessing",
        simple_explanation=(
            "Scaling (like StandardScaler) puts numerical features onto a similar scale (mean 0, standard deviation 1) "
            "so large numbers don't overpower small ones."
        ),
        tunisian_explanation=(
            "توحيد المقياس (Scaling) يرجّع الأرقام الكل في نفس المستوى باش رقم كبير ما يغطّيش على رقم صغير."
        ),
        dataset_example=(
            "`absences` ranges from 0 to 75, while `studytime` ranges from 1 to 4. Scaling balances them."
        ),
        why_needed=(
            "Distance- and weight-based models (KNN, Logistic Regression) perform poorly if features have very different ranges."
        ),
    ),
    MLConcept(
        title="Logistic Regression",
        category="ML Models",
        simple_explanation=(
            "Despite its name, Logistic Regression is a classification model. It combines features with weights "
            "and passes them through an S-curve (sigmoid) to output a probability between 0 and 1."
        ),
        tunisian_explanation=(
            "مودال يحسب احتمال النجاح بين 0% و 100% باستعمال أوزان لكل خاصية."
        ),
        dataset_example=(
            "More `failures` pushes the probability toward 0 (Fail), while higher `studytime` nudges it toward 1 (Pass)."
        ),
        why_needed=(
            "It is fast, interpretable, and gives well-calibrated probability estimates."
        ),
    ),
    MLConcept(
        title="Decision Trees",
        category="ML Models",
        simple_explanation=(
            "A Decision Tree splits students step by step using threshold questions, like a flowchart."
        ),
        tunisian_explanation=(
            "شجرة القرار تطرح أسئلة متسلسلة (نعم/لا أو أكبر/أصغر) لين توصل للتوقع."
        ),
        dataset_example=(
            "First split: `failures <= 0.5?` If yes, check `absences`; if no, predict higher risk of failure."
        ),
        why_needed=(
            "Very intuitive for beginners and handles non-linear rules without needing feature scaling."
        ),
    ),
    MLConcept(
        title="Random Forest",
        category="ML Models",
        simple_explanation=(
            "A Random Forest trains many Decision Trees on random subsets of data and features, then takes a majority vote."
        ),
        tunisian_explanation=(
            "غابة عشوائية: تخدم برشا أشجار قرار مع بعضهم وكل وحدة تعطي صوتها وفي الآخر ناخذو الأغلبية."
        ),
        dataset_example=(
            "200 trees each vote on a student; if 140 vote Pass and 60 vote Fail, the predicted Pass probability is 70%."
        ),
        why_needed=(
            "Single Decision Trees can overfit small datasets; averaging many trees reduces errors."
        ),
    ),
    MLConcept(
        title="KNN (K-Nearest Neighbors)",
        category="ML Models",
        simple_explanation=(
            "KNN predicts a new student's outcome by looking at the K most similar students in the training set."
        ),
        tunisian_explanation=(
            "يشوف أقرب K تلاميذ يشبهو للتلميذ الجديد في الداتا، وياخذ النتيجة الأكثر تكراراً عندهم."
        ),
        dataset_example=(
            "With K=7, if 5 of the 7 most similar historical students passed, KNN predicts Pass."
        ),
        why_needed=(
            "Simple, instance-based intuition — and a great example of why Scaling is critical!"
        ),
    ),
    MLConcept(
        title="Accuracy",
        category="Evaluation Metrics",
        simple_explanation=(
            "Accuracy is the percentage of all predictions (both Pass and Fail) that the model got right."
        ),
        tunisian_explanation=(
            "الدقة العامة (Accuracy) هي نسبة التوقعات الصحيحة من المجموع الكل متاع التلاميذ."
        ),
        dataset_example=(
            "If 67% of students pass, a lazy model that predicts 'Pass' for everyone gets 67% accuracy without learning anything!"
        ),
        why_needed=(
            "Good as a quick overview, but NEVER enough on its own when classes are imbalanced."
        ),
    ),
    MLConcept(
        title="Precision",
        category="Evaluation Metrics",
        simple_explanation=(
            "Precision answers: When the model predicts a class (e.g., Success), how often is it actually right?"
        ),
        tunisian_explanation=(
            "وقتلي المودال يقول التلميذ هذا باش ينجح، قداش من مرة كلامو يطلع صحيح؟"
        ),
        dataset_example=(
            "Out of 55 students predicted to pass, if 46 actually passed, Precision is 46/55 = 83.6%."
        ),
        why_needed=(
            "Helps avoid false confidence (falsely telling a struggling student they are completely safe)."
        ),
    ),
    MLConcept(
        title="Recall",
        category="Evaluation Metrics",
        simple_explanation=(
            "Recall answers: Out of all students who truly belong to a class, how many did the model successfully catch?"
        ),
        tunisian_explanation=(
            "من جملة التلاميذ الكل اللي في حالة معينة (مثلاً راسبين)، قداش من واحد قدر المودال يفيق بيه؟"
        ),
        dataset_example=(
            "Failure Recall = (correctly flagged failing students) / (all actual failing students)."
        ),
        why_needed=(
            "In education, catching at-risk students (Failure Recall) is critical so teachers can help them early!"
        ),
    ),
    MLConcept(
        title="F1-score",
        category="Evaluation Metrics",
        simple_explanation=(
            "F1-score is the harmonic mean of Precision and Recall — a single balanced score that punishes extreme trade-offs."
        ),
        tunisian_explanation=(
            "مقياس يجمع بين Precision و Recall في رقم واحد متوازن."
        ),
        dataset_example=(
            "A model with 90% Precision and 20% Recall gets a low F1-score (~33%), warning us it misses too many cases."
        ),
        why_needed=(
            "Ideal default metric when comparing models on imbalanced school datasets."
        ),
    ),
    MLConcept(
        title="Confusion Matrix",
        category="Evaluation Metrics",
        simple_explanation=(
            "A 2x2 table showing exactly where the model succeeded and where it got confused: "
            "True Negatives, False Positives, False Negatives, and True Positives."
        ),
        tunisian_explanation=(
            "جدول صغير 2x2 يورينا وين المودال صاب ووين غلط بين الناجحين والراسبين."
        ),
        dataset_example=(
            "It shows how many failing students were caught (TN) vs missed (FN/FP depending on positive label)."
        ),
        why_needed=(
            "Turns abstract percentages into real student counts you can inspect and understand."
        ),
    ),
]

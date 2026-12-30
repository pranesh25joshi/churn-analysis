import joblib
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import GradientBoostingClassifier, RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, f1_score, roc_auc_score
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler
from sklearn.svm import SVC
from sklearn.tree import DecisionTreeClassifier

df = pd.read_csv("data/customer_churn_dataset-testing-master.csv")
# print(df)
df.dropna()
X_train = df.drop(columns=["Churn", "CustomerID"])
y_train = df["Churn"]


X_train["spend_per_month"] = df["Total Spend"] / df["Tenure"]
X_train["support_calls_per_month"] = df["Support Calls"] / df["Tenure"]
X_train["delay_per_usage"] = df["Payment Delay"] / df["Usage Frequency"]

print("X_train columns:", X_train.columns.tolist())
print("y_train name:", y_train.name)

print("X_train shape:", X_train.shape)
print("y_train shape:", y_train.shape)


lr = LogisticRegression()

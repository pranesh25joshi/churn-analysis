
import pandas as pd
import matplotlib.pyplot as plt
import math

# 1. Load training dataset
df = pd.read_csv("data/customer_churn_dataset-training-master.csv")

# 2. Remove completely empty rows
df = df.dropna(how="all")

# Remove rows where target is missing
df = df.dropna(subset=["Churn"])

# 3. Define target and predictive features
TARGET = "Churn"

# Exclude CustomerID and Churn automatically
numerical_cols = [
    col for col in df.select_dtypes(include="number").columns
    if col not in ["CustomerID", TARGET]
]

# 4. Display target distribution
print("\nChurn Distribution:")
print(df[TARGET].value_counts(normalize=True) * 100)

# 5. Create plots
n_cols = 2
n_rows = math.ceil(len(numerical_cols) / n_cols)

fig, axes = plt.subplots(
    n_rows,
    n_cols,
    figsize=(16, 5 * n_rows)
)

axes = axes.flatten()

# 6. Analyze every numerical feature
for i, col in enumerate(numerical_cols):

    # Divide numerical feature into 5 equal-width bins
    bins = pd.cut(df[col], bins=5)

    # Calculate churn rate and customer count
    result = df.groupby(
        bins,
        observed=True
    )[TARGET].agg(["mean", "count"])

    # Convert churn rate into percentage
    result["churn_rate"] = result["mean"] * 100

    print(f"\n{'='*50}")
    print(f"Feature: {col}")
    print(result[["count", "churn_rate"]])

    # Plot churn rate against feature intervals
    axes[i].plot(
        range(len(result)),
        result["churn_rate"],
        marker="o",
        linewidth=2
    )

    axes[i].set_title(f"{col} vs Churn Rate")
    axes[i].set_xlabel(f"{col} Intervals")
    axes[i].set_ylabel("Churn Rate (%)")

    axes[i].set_xticks(range(len(result)))
    axes[i].set_xticklabels(
        result.index.astype(str),
        rotation=35,
        ha="right"
    )

    axes[i].grid(alpha=0.3)

# 7. Remove unused subplot
for i in range(len(numerical_cols), len(axes)):
    fig.delaxes(axes[i])

plt.suptitle(
    "Numerical Features vs Customer Churn",
    fontsize=16
)

plt.tight_layout()
plt.show()
